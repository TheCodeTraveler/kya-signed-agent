# kya-signed-agent

A tiny AI agent that signs every HTTP request it sends, so any website running [Vouched KYA](https://kya.vouched.id) can verify who it is. One file, no dependencies, Node.js 20 or newer.

## How it works

- **The private key** stays in `agent-key.json` on your machine. Never commit it: `.gitignore` keeps it out of git.
- **The public key** is in `did.json`, which GitHub Pages publishes at https://thecodetraveler.github.io/kya-signed-agent/did.json. That makes the agent's ID `did:web:thecodetraveler.github.io:kya-signed-agent`. A [did:web](https://w3c-ccg.github.io/did-method-web/) is an ID tied to a website its owner controls.
- **Every request** carries an [HTTP Message Signature](https://www.rfc-editor.org/rfc/rfc9421) in the KYA-OS `kya-http/2` format. It covers the request's method, host and full address, and it expires after five minutes.
- **Nobody registers the agent anywhere.** A site running Vouched KYA fetches `did.json`, finds the public key and checks the signature on the spot.

## Commands

| Command | What it does |
|---|---|
| `node signed-agent.mjs init` | Creates `agent-key.json` (private) and `did.json` (public) |
| `node signed-agent.mjs identity` | Checks that the published `did.json` matches your key |
| `node signed-agent.mjs visit` | Sends a signed `GET` to the site |
| `node signed-agent.mjs impostor` | Claims to be the agent, but signs with a different key |
| `node signed-agent.mjs unsigned` | Sends the same `GET` with no signature |
| `bash tunnel.sh` | Gives a dev server on `localhost:3000` a public `https://` address through [localhost.run](https://localhost.run), and saves it for the commands above |

The site is the address after the command (`node signed-agent.mjs visit https://example.com/`), or the one `tunnel.sh` saved.

## Make it your own

1. Fork this repository.
2. In your fork, open **Settings > Pages**, set **Source** to **Deploy from a branch**, the branch to **main** and the folder to **/ (root)**, and click **Save**.
3. Clone your fork, then point the agent at your own ID. Use your GitHub username in lowercase. You only need `AGENT_DID` for `init`: the agent remembers its ID after that.

   ```bash
   export AGENT_DID=did:web:your-username.github.io:kya-signed-agent
   node signed-agent.mjs init
   ```

4. Commit and push the new `did.json`, wait a minute for GitHub Pages, then check it:

   ```bash
   node signed-agent.mjs identity
   ```

5. Send a signed request to your site:

   ```bash
   node signed-agent.mjs visit https://your-site.example/
   ```
