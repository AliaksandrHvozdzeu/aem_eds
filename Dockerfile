FROM node:22-slim

RUN apt-get update && apt-get install -y \
    git \
    curl \
    ca-certificates \
    zstd \
    --no-install-recommends \
    && update-ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Install Ollama binary (auto-detects CUDA at runtime via NVIDIA Container Toolkit)
RUN curl -fsSL https://ollama.com/install.sh | sh

RUN npm install -g @adobe/aem-cli wrangler

# Bake the dev launcher into the image (LF-safe, never touched by Windows volume mount)
RUN printf '%s\n' \
    '#!/usr/bin/env bash' \
    'set -e' \
    '' \
    'AEM="\033[1;36m"; WRG="\033[1;35m"; OLL="\033[1;33m"; ERR="\033[1;31m"; RST="\033[0m"' \
    'log_aem() { while IFS= read -r l; do echo -e "${AEM}[AEM]${RST} $l"; done; }' \
    'log_wrg() { while IFS= read -r l; do echo -e "${WRG}[WRG]${RST} $l"; done; }' \
    'log_oll() { while IFS= read -r l; do echo -e "${OLL}[OLL]${RST} $l"; done; }' \
    '' \
    'cleanup() {' \
    '  echo -e "\n${ERR}Stopping all processes...${RST}"' \
    '  kill "$AEM_PID" "$WRG_PID" "$OLL_PID" 2>/dev/null' \
    '  wait "$AEM_PID" "$WRG_PID" "$OLL_PID" 2>/dev/null' \
    '  echo Done.' \
    '}' \
    'trap cleanup INT TERM' \
    '' \
    '# ── Ollama ──────────────────────────────────────────────────────────────────' \
    'echo -e "${OLL}[OLL]${RST} Starting Ollama server..."' \
    'OLLAMA_HOST=0.0.0.0 ollama serve 2>&1 | log_oll &' \
    'OLL_PID=$!' \
    '' \
    'echo -e "${OLL}[OLL]${RST} Waiting for Ollama to be ready..."' \
    'until curl -sf http://localhost:11434/api/tags > /dev/null 2>&1; do sleep 1; done' \
    'echo -e "${OLL}[OLL]${RST} Ollama is up."' \
    '' \
    'if ! ollama list 2>/dev/null | grep -q "mistral"; then' \
    '  echo -e "${OLL}[OLL]${RST} Pulling mistral model (first run — ~4 GB, please wait)..."' \
    '  ollama pull mistral 2>&1 | log_oll' \
    'fi' \
    'echo -e "${OLL}[OLL]${RST} mistral ready."' \
    '' \
    '# ── AEM ─────────────────────────────────────────────────────────────────────' \
    'if [ ! -d /app/site ]; then' \
    '  echo -e "${AEM}[AEM]${RST} Cloning aem-boilerplate..."' \
    '  git clone https://github.com/adobe/aem-boilerplate.git /app/site' \
    'fi' \
    'if [ ! -d /app/site/node_modules ]; then' \
    '  echo -e "${AEM}[AEM]${RST} Running npm install..."' \
    '  npm --prefix /app/site install' \
    'fi' \
    '' \
    'echo -e "${AEM}[AEM]${RST} Starting aem up on :3000 ..."' \
    '( cd /app/site && aem up --addr 0.0.0.0 2>&1 | log_aem ) &' \
    'AEM_PID=$!' \
    'sleep 3' \
    '' \
    '# ── Wrangler ────────────────────────────────────────────────────────────────' \
    'echo -e "${WRG}[WRG]${RST} Starting wrangler dev on :8787 ..."' \
    '( cd /app && wrangler dev 2>&1 | log_wrg ) &' \
    'WRG_PID=$!' \
    '' \
    'echo ""' \
    'echo -e "  ${OLL}Ollama   →  http://localhost:11434${RST}"' \
    'echo -e "  ${AEM}AEM EDS  →  http://localhost:3000${RST}"' \
    'echo -e "  ${WRG}Static   →  http://localhost:8787/?mode=ai${RST}"' \
    'echo -e "  ${WRG}RAG      →  http://localhost:8787/?ai=true   (BM25 + mistral)${RST}"' \
    'echo -e "  Press ${ERR}Ctrl+C${RST} to stop everything."' \
    'echo ""' \
    '' \
    'wait -n "$AEM_PID" "$WRG_PID" "$OLL_PID" 2>/dev/null || true' \
    'cleanup' \
    > /usr/local/bin/dev-start \
    && chmod +x /usr/local/bin/dev-start

WORKDIR /app

EXPOSE 3000 3001 8787 11434

CMD ["dev-start"]
