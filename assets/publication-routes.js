// Deployment switch. Never take destinations from an input, URL or stored token.
export function routes({owner, repo}, ownerPublication = false) {
  const source = owner + "/" + repo;
  if (source === "achl0902-web/stock-advisor" && (ownerPublication || globalThis.window?.saSplitPublication === true)) {
    return Object.freeze({source, data: source + "-data", executor: source + "-runner"});
  }
  return Object.freeze({source, data:source, executor:source});
}
