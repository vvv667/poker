#!/bin/bash
# Pack into a single self-extracting deploy script
# Usage: bash cicd/pack.sh -> generates deploy-all.sh

set -e
cd "$(dirname "$0")/.."

echo "Packing..."

# Create tar.gz and base64 encode
TAR_B64=$(tar -czf - --transform='s,^,poker-battle/,' \
    src/client/index.html src/client/battle.html src/client/poker.html \
    src/game-logic.js src/server/server.js \
    package.json package-lock.json \
    | base64)

# Write deploy-all.sh using python to avoid heredoc issues on Windows
python -c "
import sys
header = '''#!/bin/bash
# Poker Battle - Self-extracting deploy script
# Usage: bash deploy-all.sh
# Custom port: PORT=8080 bash deploy-all.sh
set -e
PORT=\"\${PORT:-3000}\"
APP_DIR=\"poker-battle\"
echo \"=== Poker Battle Deployment ===\"

install_node() {
  echo \"[1/4] Node.js not found. Installing...\"
  if command -v apt-get &>/dev/null; then
    echo \"  Detected: Debian/Ubuntu\"; sudo apt-get update -y -qq; sudo apt-get install -y -qq nodejs npm
  elif command -v yum &>/dev/null; then
    echo \"  Detected: CentOS/RHEL\"
    if command -v dnf &>/dev/null; then sudo dnf install -y nodejs npm; else sudo yum install -y nodejs npm; fi
  elif command -v apk &>/dev/null; then
    echo \"  Detected: Alpine\"; sudo apk add --no-cache nodejs npm
  else
    echo \"  ERROR: Cannot detect package manager. Install Node.js manually.\"; exit 1
  fi
  command -v node &>/dev/null || { echo \"  ERROR: Node.js install failed.\"; exit 1; }
}

if command -v node &>/dev/null; then echo \"[1/4] Node.js found: \\\$(node -v)\"; else install_node; echo \"  Installed: \\\$(node -v)\"; fi
if ! command -v npm &>/dev/null; then
  if command -v apt-get &>/dev/null; then sudo apt-get install -y -qq npm
  elif command -v yum &>/dev/null; then sudo yum install -y npm
  elif command -v apk &>/dev/null; then sudo apk add --no-cache npm; fi
fi
command -v npm &>/dev/null || { echo \"ERROR: npm not available.\"; exit 1; }

echo \"[2/4] Extracting...\"
SDIR=\"\\\$(cd \\\"\\\$(dirname \\\"\\\$0\\\")\\\" && pwd)\"; cd \"\\\$SDIR\"
sed '1,/^__ARCHIVE__\\\$/d' \"\\\$0\" | base64 -d | tar -xzf -

echo \"[3/4] Installing dependencies...\"
cd \"\\\$APP_DIR\"; npm install --production; cd \"\\\$SDIR/\\\$APP_DIR\"

if [ -f server.pid ]; then
  OLD=\\\$(cat server.pid); kill -0 \"\\\$OLD\" 2>/dev/null && { echo \"  Stopping old (PID \\\$OLD)...\"; kill \"\\\$OLD\"; sleep 1; }; rm -f server.pid
fi

echo \"[4/4] Starting on port \\\$PORT...\"
PORT=\\\$PORT nohup node src/server/server.js > server.log 2>&1 &
echo \\\$! > server.pid; sleep 1
if kill -0 \"\\\$(cat server.pid)\" 2>/dev/null; then
  IP=\\\$(hostname -I 2>/dev/null | awk '{print \\\$1}' || echo localhost)
  echo \"\"
  echo \"=== Deploy OK ===\"
  echo \"  PID:    \\\$(cat server.pid)\"
  echo \"  Log:    \\\$(pwd)/server.log\"
  echo \"  Access: http://\\\${IP}:\\\${PORT}\"
  echo \"  Stop:   kill \\\\\\\$(cat \\\$(pwd)/server.pid)\"
else echo \"ERROR: start failed. Check server.log\"; exit 1; fi
exit 0
__ARCHIVE__
'''
with open('deploy-all.sh', 'w', newline='\\n') as f:
    f.write(header)
"

# Append the base64 payload
echo "$TAR_B64" >> deploy-all.sh
chmod +x deploy-all.sh

SIZE=$(ls -lh deploy-all.sh | awk '{print $5}')
echo "Done! deploy-all.sh ($SIZE)"
echo "Deploy: copy to server, then: bash deploy-all.sh"
