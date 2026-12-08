#!/bin/bash
# tunnel.sh: gives the dev server on localhost:3000 a public https:// address
# through localhost.run, and saves it in .site-url for signed-agent.mjs.
# Stop it with: kill $(cat .tunnel.pid)
rm -f .site-url .tunnel.log
ssh -o StrictHostKeyChecking=accept-new -o ServerAliveInterval=30 -R 80:localhost:3000 nokey@localhost.run > .tunnel.log 2>&1 &
echo $! > .tunnel.pid
for i in $(seq 1 30); do
  url=$(grep -o 'https://[a-z0-9.-]*\.lhr\.life' .tunnel.log | head -1)
  if [ -n "$url" ]; then
    echo "$url/" > .site-url
    echo "Tunnel open: $url/"
    exit 0
  fi
  sleep 1
done
echo "No tunnel address after 30 seconds. Here's what localhost.run said:"
cat .tunnel.log
exit 1
