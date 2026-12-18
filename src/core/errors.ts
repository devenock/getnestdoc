// A known failure whose message is the whole story — what went wrong and what to do — so it's printed as one line without a stack trace, still exit 4. Anything else reaching the top level is a real bug and keeps its stack.
export class UserFacingError extends Error {
  override name = "UserFacingError";
}
