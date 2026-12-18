# Empire Agrocenter Limited – website + product & branch management

Your existing website (branding, colours, layout, photos) runs on a server with a database. Customers browse products and send inquiries to your WhatsApp (0725521566). Ordering (cart/checkout) has been removed.

## Easiest way on Windows
Move this folder to your Desktop, then double-click `start.bat`. It installs, asks you to choose the admin email and password once, and opens the shop.

## Run it by hand
1. Install Node.js 22.13 or newer (the database is built into Node, nothing else to install).
2. In this folder: `npm install`
3. First start (creates the admin, 10+ character password):
   - Mac/Linux: `ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='your-long-password' npm start`
   - Windows (PowerShell): `$env:ADMIN_EMAIL='you@example.com'; $env:ADMIN_PASSWORD='your-long-password'; npm start`
4. Website: http://localhost:3000   Staff login: http://localhost:3000/admin-login.html

## Admin dashboard
- **Products**: add, edit, delete; set price, stock, description, active/hidden.
- **Branches**: add, edit, delete.
- **Staff accounts** (admin only): create logins, deactivate.

| Role | Can do |
|---|---|
| admin | everything, including staff accounts |
| manager | products and branches |
| staff | view branches only |

## Files
`public/index.html` website · `public/admin-login.html` login page · `views/admin.html` dashboard (only served to a logged-in staff member) · `server.js` API + security · `data/empire.db` database (**back it up**) · `test/api.test.js` (`npm test`).

## Security built in
scrypt-hashed passwords (none in website code); random server-side sessions in HttpOnly + SameSite=Strict cookies; login rate limit; role checks on every admin route; custom-header check against cross-site requests; parameterised SQL; input validation.

## Going live
Use a Node host with a persistent disk (VPS, Render, Railway, Fly.io…), set `NODE_ENV=production`, serve over HTTPS, keep `data/` on the persistent disk and back it up.

## Note
If you ran an earlier version that had ordering, its old order data stays inside `data/empire.db` untouched but is no longer used or shown.
