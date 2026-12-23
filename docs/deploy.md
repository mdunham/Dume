# Deploying

Live at https://dume.consult-matt.com, a subdomain of consult-matt.com on Hostinger, served from `public_html/dume` inside the main site. The plan's website slots are full, so it can't be a site of its own.

1. `npm test`, `npm run build`, `npm run audit:build`, and with `npm run preview` running, `npm run test:browser`.
2. Pack `dist/`, upload the archive to the account's home folder (not the web root) and unpack it into `public_html/dume`. Don't use a deploy that replaces a whole site: the parent folder is consult-matt.com.
   Name the archive after the commit. The previous ones stay in `~/dume-deploy` as a way back.
3. `DUME_URL=https://dume.consult-matt.com/ npm run test:live`.

Players pick up a new version on their next launch, or by pressing Restart if they're mid-game. It waits while Dume is open more than once.

`public/.htaccess` has to set Cache-Control inside a `FilesMatch`, or the parent site's rule caches `sw.js` for a year.

## Still to check on real devices

- Android Chrome and iPhone Safari, in a tab and from the Home Screen: touch, audio, rotation, safe areas, offline, and frame rate with four fighters.
- A photo-based fighter through the importer, including compressed textures, and the owner's sign-off on the likeness.
