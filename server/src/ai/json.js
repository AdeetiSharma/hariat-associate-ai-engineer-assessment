// Models sometimes wrap the object in a code fence or a label such as "tool_call:".
export function extractJson(text) {
  return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}
