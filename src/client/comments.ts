import type { Comment } from "../shared/types.js";

export interface CommentPanelState {
  comments: Comment[];
  draft: string;
  error: string | null;
}

const MAX_COMMENT_LENGTH = 2000;
const EMPTY_COMMENT_ERROR = "Les commentaires vides ne sont pas autorisés";
const MAX_LENGTH_ERROR = `Commentaire : ${MAX_COMMENT_LENGTH} caractères maximum.`;
const SERVICE_UNAVAILABLE_ERROR = "le service d'enregistrement des commentaires est indisponible";

const pad2 = (n: number): string => String(n).padStart(2, "0");

export function formatCommentTimestamp(isoDate: string): string {
  const date = new Date(isoDate);
  const day = pad2(date.getDate());
  const month = pad2(date.getMonth() + 1);
  const year = String(date.getFullYear());
  const hours = pad2(date.getHours());
  const minutes = pad2(date.getMinutes());
  const seconds = pad2(date.getSeconds());
  return `${day}/${month}/${year} ${hours}:${minutes}:${seconds}`;
}

export async function submitComment(
  state: CommentPanelState,
  publish: (text: string) => Promise<Comment>,
): Promise<CommentPanelState> {
  const normalizedText = state.draft.replace(/\r\n?/g, "\n");
  if (normalizedText.trim().length === 0) {
    return { ...state, error: EMPTY_COMMENT_ERROR };
  }
  if (normalizedText.length > MAX_COMMENT_LENGTH) {
    return { ...state, error: MAX_LENGTH_ERROR };
  }

  try {
    const created = await publish(normalizedText);
    return {
      comments: [...state.comments, created],
      draft: "",
      error: null,
    };
  } catch {
    return {
      ...state,
      error: SERVICE_UNAVAILABLE_ERROR,
    };
  }
}
