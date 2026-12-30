# Hosting

Rocket3D comes in two builds.

## Files only

```sh
npx vite build --mode demo
```

This is what the public demo runs. The files in `dist/` work in any folder of any
web server: there is no ONLINE in the menu, and the game sends nothing. For
Cloudflare, `npm run deploy:demo` builds and uploads them with the settings in
`wrangler.demo.jsonc`. `public/_headers` has the security headers; other servers
need them in their own configuration.

Whoever hosts a copy is responsible for its privacy notice. Change the one between
`<!-- demo -->` and `<!-- /demo -->` on the ABOUT page in `game.html`, which names
Cloudflare and links to the issues of this repository. If you change the game, the
license asks you to offer your source code to the players: change the links to it
too.

## With online play

```sh
npm run build
npm run rooms
```

This runs the game and its rooms on your own computer. Open
<http://localhost:8787> in two browsers, choose ONLINE and use the family code
`test`.

For a server on the internet you need an account at
[Cloudflare](https://workers.cloudflare.com), where the free plan is enough for a
few friends:

1. `npx wrangler login`
2. `npx wrangler secret put FAMILY_CODE`, and choose a code that is hard to guess
3. `npm run deploy`

Everybody who knows the code can join. The server checks who comes in and the
size and number of messages, but the computers of the players decide together what
happens in the game. Give the code only to people you trust: a player with a
changed copy of the game can cheat or spoil a match.
