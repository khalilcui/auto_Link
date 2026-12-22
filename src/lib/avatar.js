// SQL piece that gives a user's picture version (milliseconds of the last upload), or NULL when there is no picture.
// Pages build the picture link as /api/profile/avatar/<id>?v=<version>, so a new upload gets a new link.
// `idColumn` is always a fixed column name written in our code (for example 'u.id'), never user input.
const AVATAR_V = (idColumn) => `(SELECT (EXTRACT(EPOCH FROM a.updated_at) * 1000)::bigint FROM avatars a WHERE a.user_id = ${idColumn})`;

module.exports = { AVATAR_V };
