import assert from "node:assert/strict";
import { test } from "node:test";
import { formatCommentTimestamp, submitComment, type CommentPanelState } from "../src/client/comments.js";
import type { Comment, Page } from "../src/shared/types.js";

process.env.PGLITE_DIR = "memory://";
const { handle } = await import("../src/server/handler.js");

async function call<T>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const response = await handle(
    new Request(`http://test.local${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  const text = await response.text();
  return { status: response.status, data: (text ? JSON.parse(text) : undefined) as T };
}

async function createTestPage(title: string): Promise<string> {
  const page = await call<Page>("POST", "/api/pages", { title });
  assert.equal(page.status, 201);
  return page.data.id;
}

test("CA1 — Publier un commentaire sur une page sans modifier son contenu", async () => {
  const pageBefore = await call<Page>("GET", "/api/pages/plan-de-lancement");
  assert.equal(pageBefore.status, 200);

  const initialComments = await call<Comment[]>("GET", "/api/pages/plan-de-lancement/comments");
  assert.equal(initialComments.status, 200);
  assert.deepEqual(initialComments.data, []);

  const beforePublish = Date.now();
  const created = await call<Comment>("POST", "/api/pages/plan-de-lancement/comments", {
    author: "Hugo",
    text: "Merci de vérifier le planning",
  });
  const afterPublish = Date.now();

  assert.equal(created.status, 201);
  assert.equal(created.data.pageId, "plan-de-lancement");
  assert.equal(created.data.author, "Hugo");
  assert.equal(created.data.text, "Merci de vérifier le planning");
  assert.ok(created.data.id.length > 0);

  const createdMs = Date.parse(created.data.createdAt);
  assert.ok(!Number.isNaN(createdMs), "createdAt doit être une date ISO valide");
  assert.ok(Math.abs(createdMs - beforePublish) < 60_000 || Math.abs(createdMs - afterPublish) < 60_000);

  const afterComments = await call<Comment[]>("GET", "/api/pages/plan-de-lancement/comments");
  assert.equal(afterComments.status, 200);
  assert.equal(afterComments.data.length, 1);
  assert.equal(afterComments.data[0]?.text, "Merci de vérifier le planning");
  assert.equal(afterComments.data[0]?.author, "Hugo");

  const pageAfter = await call<Page>("GET", "/api/pages/plan-de-lancement");
  assert.equal(pageAfter.status, 200);
  assert.equal(pageAfter.data.title, pageBefore.data.title);
  assert.deepEqual(pageAfter.data.blocks, pageBefore.data.blocks);
});

test("CA1 — Formater l'horodatage d'un commentaire au format jj/MM/aaaa HH:mm:ss", () => {
  const date = new Date(2026, 11, 11, 9, 5, 3);
  const formatted = formatCommentTimestamp(date.toISOString());
  assert.match(formatted, /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/);
  assert.equal(formatted, "11/12/2026 09:05:03");
});

test("CA1 — Publier un commentaire sur une page inexistante renvoie 404", async () => {
  const res = await call<{ error: string }>("POST", "/api/pages/page-inexistante/comments", {
    author: "Hugo",
    text: "Commentaire orphelin",
  });
  assert.equal(res.status, 404);
  assert.equal(res.data.error, "Page introuvable.");
});

test("CA2 — Un commentaire vide ou composé uniquement d'espaces est refusé", async () => {
  const pageId = await createTestPage("Test CA2");

  for (const blank of ["", "   ", "\t\n  \r\n"]) {
    const res = await call<{ error: string }>("POST", `/api/pages/${pageId}/comments`, {
      author: "Hugo",
      text: blank,
    });
    assert.equal(res.status, 400);
    assert.equal(res.data.error, "Les commentaires vides ne sont pas autorisés");
  }

  const list = await call<Comment[]>("GET", `/api/pages/${pageId}/comments`);
  assert.equal(list.status, 200);
  assert.deepEqual(list.data, []);
});

test("CA3 — Un commentaire de exactement 2 000 unités UTF-16 (LF normalisé) est publié sans troncature", async () => {
  const pageId = await createTestPage("Test CA3");

  // 1998 'a' + '\r\n' (normalisé en '\n') + 'b' = 2000 unités UTF-16
  const textWithCrLf = `${"a".repeat(1998)}\r\nb`;
  const expectedNormalized = `${"a".repeat(1998)}\nb`;
  assert.equal(expectedNormalized.length, 2000);

  const created = await call<Comment>("POST", `/api/pages/${pageId}/comments`, {
    author: "Hugo",
    text: textWithCrLf,
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.text, expectedNormalized);
  assert.equal(created.data.text.length, 2000);

  const list = await call<Comment[]>("GET", `/api/pages/${pageId}/comments`);
  assert.equal(list.status, 200);
  assert.equal(list.data.length, 1);
  assert.equal(list.data[0]?.text, expectedNormalized);
});

test("CA4 — Un commentaire de 2 001 unités UTF-16 est bloqué et le texte saisi reste dans le champ", async () => {
  const pageId = await createTestPage("Test CA4");

  const tooLong = "a".repeat(2001);
  const res = await call<{ error: string }>("POST", `/api/pages/${pageId}/comments`, {
    author: "Hugo",
    text: tooLong,
  });
  assert.equal(res.status, 400);
  assert.equal(res.data.error, "Commentaire : 2000 caractères maximum.");

  const list = await call<Comment[]>("GET", `/api/pages/${pageId}/comments`);
  assert.equal(list.status, 200);
  assert.deepEqual(list.data, []);

  const initialState: CommentPanelState = { comments: [], draft: tooLong, error: null };
  const nextState = await submitComment(initialState, async () => {
    throw new Error("Ne doit pas appeler le service pour un texte trop long");
  });
  assert.equal(nextState.comments.length, 0);
  assert.equal(nextState.draft, tooLong);
  assert.equal(nextState.error, "Commentaire : 2000 caractères maximum.");
});

test("CA5 — L'échec du service d'enregistrement conserve le texte et n'ajoute aucun commentaire", async () => {
  const initialState: CommentPanelState = {
    comments: [],
    draft: "Merci de vérifier le planning",
    error: null,
  };

  const nextState = await submitComment(initialState, async () => {
    throw new Error("Service unavailable");
  });

  assert.equal(nextState.error, "le service d'enregistrement des commentaires est indisponible");
  assert.equal(nextState.draft, "Merci de vérifier le planning");
  assert.deepEqual(nextState.comments, []);
});
