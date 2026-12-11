import { randomUUID } from "node:crypto";
import type { Comment } from "../shared/types.js";
import { cleanCommentAuthor, cleanCommentText, ValidationError } from "../shared/validation.js";
import { sql } from "./db.js";
import { HttpError } from "./errors.js";
import { getPage } from "./pages.js";

interface CommentRow {
  id: string;
  page_id: string;
  author: string;
  text: string;
  created_at: Date | string;
}

const toComment = (row: CommentRow): Comment => ({
  id: row.id,
  pageId: row.page_id,
  author: row.author,
  text: row.text,
  createdAt: new Date(row.created_at).toISOString(),
});

export async function listComments(pageId: string): Promise<Comment[]> {
  await getPage(pageId);
  const rows = await sql<CommentRow>(
    "select id, page_id, author, text, created_at from comments where page_id = $1 order by created_at asc, id asc",
    [pageId],
  );
  return rows.map(toComment);
}

export async function createComment(
  pageId: string,
  input: { author?: unknown; text?: unknown },
): Promise<Comment> {
  await getPage(pageId);
  let text: string;
  try {
    text = cleanCommentText(input.text);
  } catch (err) {
    if (err instanceof ValidationError) throw new HttpError(400, err.message);
    throw err;
  }
  const author = cleanCommentAuthor(input.author);
  const [row] = await sql<CommentRow>(
    "insert into comments (id, page_id, author, text) values ($1, $2, $3, $4) returning *",
    [randomUUID(), pageId, author, text],
  );
  if (!row) throw new HttpError(500, "Erreur lors de l'enregistrement du commentaire.");
  return toComment(row);
}
