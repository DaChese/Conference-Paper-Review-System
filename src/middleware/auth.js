/*
 * Purpose: check the signed-in account, its roles, and tokens for change requests.
 */

export function loadUser(db) {
  return (req, _res, next) => {
    // Read the roles again so a changed permission takes effect on the next request.
    if (req.session.username) {
      const user = db
        .prepare('SELECT username, first_name, last_name FROM Account WHERE username = ?')
        .get(req.session.username);
      // A session alone is not enough if the account no longer exists.
      if (user) {
        user.roles = db
          .prepare('SELECT role_name FROM AccountRole WHERE username = ? ORDER BY role_name')
          .all(user.username)
          .map((row) => row.role_name);
        req.user = user;
      }
    }
    next();
  };
}
// Use this for routes that need a login but do not require one specific role.
export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in to continue.' });
  next();
}
// Hiding a sidebar link is not enough. The server also checks the role before allowing the request.
export function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Please log in to continue.' });
    if (!req.user.roles.includes(role))
      return res.status(403).json({ error: `Access denied. ${role} role is required.` });
    next();
  };
}
// A matching token ties a change request to this session instead of trusting the cookie alone.
export function csrfProtection(req, res, next) {
  // Read-only requests can continue without a token; changes must pass the check below.
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (!req.session.csrf || req.get('X-CSRF-Token') !== req.session.csrf)
    return res
      .status(403)
      .json({ error: 'Your security token is missing or expired. Reload the page and try again.' });
  next();
}
