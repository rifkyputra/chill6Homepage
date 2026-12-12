// SQL callers use aliases j (journal), e (entry). Each ? is bound to the trusted actor.
// Authorization stays in the query/write, never a cached preliminary permission result.
export const JOURNAL_ACCESS = `j.deleted_at IS NULL AND (j.owner_id = ? OR EXISTS (SELECT 1 FROM journal_members jm WHERE jm.journal_id=j.id AND jm.user_id=?))`;
export const ENTRY_ACCESS = `${JOURNAL_ACCESS} AND e.deleted_at IS NULL AND (e.state='published' OR e.author_id=?)`;
// Alias u (island owner). Both ? are bound to the trusted actor: the owner or a listed guest.
export const LOUNGE_ACCESS = `(u.id = ? OR EXISTS (SELECT 1 FROM lounge_guests g WHERE g.owner_id=u.id AND g.guest_id=?))`;
// Alias m (moment or moment media). Bind actor id three times, then the request time.
export const MOMENT_ACCESS = `(m.owner_id=? OR (
  ? IN (SELECT g.guest_id FROM lounge_guests g JOIN user u ON u.id=g.guest_id
    WHERE g.owner_id=m.owner_id ORDER BY g.added_at DESC,u.username ASC LIMIT 5)
  AND EXISTS (SELECT 1 FROM moments own WHERE own.owner_id=? AND own.expires_at>?)
))`;
