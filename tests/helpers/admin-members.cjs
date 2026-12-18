// Användare sidas på servern (Visa fler, 2026-12-06): GET /api/administration skickar inte längre företagets alla medlemmar.
// En medlem hittas med part=users (sökningen) och läses med part=person, i samma form som medlemmarna hade förut
// (id, role, canDeleteControls, workflowPermissions, isActive, user { id, name, email, … }).

/**
 * The member that `match` names, as the company's admin sees it, or null.
 * @param request Playwright APIRequestContext of a signed-in admin
 * @param base the instance's address
 * @param match an e-mail address, or a function on a list row ({ kind, id, name, email, role, status })
 */
async function findMember(request, base, match) {
  const byEmail = typeof match === "string";
  let cursor = null;
  for (let page = 0; page < 40; page += 1) {
    const query = `${byEmail ? `&q=${encodeURIComponent(match)}` : ""}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const response = await request.get(`${base}/api/administration?part=users${query}`);
    if (!response.ok()) throw new Error(`Användare: ${response.status()} ${await response.text()}`);
    const list = await response.json();
    const row = (list.items ?? []).find((item) => item.kind === "member" && (byEmail ? item.email.toLowerCase() === match.toLowerCase() : match(item)));
    if (row) {
      const person = await request.get(`${base}/api/administration?part=person&id=${encodeURIComponent(row.id)}`);
      if (!person.ok()) throw new Error(`Personen: ${person.status()} ${await person.text()}`);
      return (await person.json()).member ?? null;
    }
    if (!list.next) return null;
    cursor = list.next;
  }
  return null;
}

module.exports = { findMember };
