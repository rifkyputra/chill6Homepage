// SQL callers use aliases j (journal), e (entry). Each ? is bound to the trusted actor.
// Authorization stays in the query/write, never a cached preliminary permission result.
export const JOURNAL_ACCESS = `j.deleted_at IS NULL AND (j.owner_id = ? OR EXISTS (SELECT 1 FROM journal_members jm WHERE jm.journal_id=j.id AND jm.user_id=?))`;
export const ENTRY_ACCESS = `${JOURNAL_ACCESS} AND e.deleted_at IS NULL AND (e.state='published' OR e.author_id=?)`;
