export const MODEL_LIST_TIMEOUT_MS = 20_000;
export const MODEL_REQUEST_TIMEOUT_MS = 180_000;
export const GENERATION_TIMEOUT_MS = 7 * 60_000;

export function modelRequestTimeout(environment) {
  const value = Number(environment.DESIGNER_LLM_TIMEOUT_MS);
  return Number.isInteger(value) && value >= 1_000 && value <= 240_000 ? value : MODEL_REQUEST_TIMEOUT_MS;
}
