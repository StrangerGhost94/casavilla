/** An address under /api that doesn't exist says so (without this, the area pages would answer it with "200 OK"). */
const none = () => Response.json({ error: "Not found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
export { none as GET, none as POST, none as PUT, none as PATCH, none as DELETE };
