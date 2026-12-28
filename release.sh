#!/usr/bin/env bash
set -euo pipefail

# StreamLink Live release helper
# Usage:
#   ./release.sh                       # interactive numbered menu (0, 1, 2, 3, 4)
#   ./release.sh 0                     # list all versions (git tags + releases.json)
#   ./release.sh 1 | patch             # 1.0.0 -> 1.0.1
#   ./release.sh 2 | minor             # 1.0.0 -> 1.1.0
#   ./release.sh 3 | major             # 1.0.0 -> 2.0.0
#   ./release.sh 1.2.0                 # exact semver
# Options:
#   --ai | --notes-mode ai             # generate release notes with AI (agy CLI, fallback to Gemini/OpenAI/Ollama/git)
#   --auto | --notes-mode auto         # generate release notes automatically from git commits (default in CLI mode)
#   --no-push                          # commit & tag locally without pushing
#   --dry-run                          # preview version bump and generated notes without modifying files

export PATH="$HOME/.local/bin:$PATH"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

RELEASES_JSON="apps/desktop/src/assets/releases.json"
NO_PUSH=false
DRY_RUN=false
LIST_ONLY=false
NOTES_MODE=""
BUMP=""
INTERACTIVE=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --no-push) NO_PUSH=true; shift ;;
    --dry-run) DRY_RUN=true; shift ;;
    --list|-l) LIST_ONLY=true; shift ;;
    --ai) NOTES_MODE="ai"; shift ;;
    --auto) NOTES_MODE="auto"; shift ;;
    --notes-mode)
      NOTES_MODE="${2:-auto}"
      shift 2
      ;;
    -h|--help)
      sed -n '3,17p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      if [[ -z "$BUMP" ]]; then
        BUMP="$1"
        shift
      else
        echo "Error: unexpected argument '$1'" >&2
        exit 1
      fi
      ;;
  esac
done

CURRENT_VERSION="$(node -p "require('./package.json').version")"
IFS='.' read -r MAJOR MINOR PATCH <<< "$CURRENT_VERSION"
NEXT_PATCH="${MAJOR}.${MINOR}.$((PATCH + 1))"
NEXT_MINOR="${MAJOR}.$((MINOR + 1)).0"
NEXT_MAJOR="$((MAJOR + 1)).0.0"

show_versions() {
  echo "Current app version: v${CURRENT_VERSION}"
  echo ""
  echo "Git tags:"
  TAGS="$(git tag --sort=-v:refname || true)"
  if [[ -n "$TAGS" ]]; then
    echo "$TAGS" | sed 's/^/  - /'
  else
    echo "  (none yet)"
  fi
  if [[ -f "$RELEASES_JSON" ]]; then
    echo ""
    echo "Bundled app version history (${RELEASES_JSON}):"
    node -e "
      const list = JSON.parse(require('node:fs').readFileSync(process.argv[1], 'utf8'));
      for (const r of list) console.log('  - ' + r.tag + ' (' + r.date + ') [' + (r.source || 'git') + ']');
    " "$RELEASES_JSON"
  fi
}

# Interactive numbered menu when no bump/list option is provided
if [[ "$LIST_ONLY" == false && -z "$BUMP" ]]; then
  INTERACTIVE=true
  echo "=== StreamLink Live Release (current: v${CURRENT_VERSION}) ==="
  echo "  0) List all versions"
  echo "  1) Patch  -> v${NEXT_PATCH}"
  echo "  2) Minor  -> v${NEXT_MINOR}"
  echo "  3) Major  -> v${NEXT_MAJOR}"
  echo "  4) Custom version (X.Y.Z)"
  read -r -p "Select option [0-4]: " CHOICE
  case "$CHOICE" in
    0) LIST_ONLY=true ;;
    1) BUMP="patch" ;;
    2) BUMP="minor" ;;
    3) BUMP="major" ;;
    4) read -r -p "Enter version (X.Y.Z): " BUMP ;;
    *)
      echo "Invalid selection '${CHOICE}'." >&2
      exit 1
      ;;
  esac
fi

if [[ "$BUMP" == "0" ]]; then
  LIST_ONLY=true
fi

if [[ "$LIST_ONLY" == true ]]; then
  show_versions
  exit 0
fi

case "$BUMP" in
  1|patch) NEXT_VERSION="$NEXT_PATCH" ;;
  2|minor) NEXT_VERSION="$NEXT_MINOR" ;;
  3|major) NEXT_VERSION="$NEXT_MAJOR" ;;
  *)
    if [[ ! "$BUMP" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
      echo "Error: invalid version '$BUMP'. Expected 0, 1, 2, 3, patch, minor, major, or X.Y.Z" >&2
      exit 1
    fi
    NEXT_VERSION="$BUMP"
    ;;
esac

if [[ "$INTERACTIVE" == true ]]; then
  if [[ -z "$NOTES_MODE" ]]; then
    echo ""
    echo "Release notes generator:"
    echo "  1) AI (agy)"
    echo "  2) Auto from git commits"
    read -r -p "Select notes mode [1-2] (default 1): " NOTES_CHOICE
    case "${NOTES_CHOICE:-1}" in
      1) NOTES_MODE="ai" ;;
      2) NOTES_MODE="auto" ;;
      *)
        echo "Invalid selection '${NOTES_CHOICE}'." >&2
        exit 1
        ;;
    esac
  fi

  if [[ "$DRY_RUN" == false && "$NO_PUSH" == false ]]; then
    echo ""
    echo "Release action:"
    echo "  0) Preview only (dry run)"
    echo "  1) Commit, tag & push to GitHub (triggers build & release)"
    echo "  2) Commit & tag locally only (no push)"
    read -r -p "Select action [0-2] (default 1): " ACTION_CHOICE
    case "${ACTION_CHOICE:-1}" in
      0) DRY_RUN=true ;;
      1) ;;
      2) NO_PUSH=true ;;
      *)
        echo "Invalid selection '${ACTION_CHOICE}'." >&2
        exit 1
        ;;
    esac
  fi
fi

NOTES_MODE="${NOTES_MODE:-auto}"
TAG="v${NEXT_VERSION}"
RELEASE_DATE="$(date -u +%Y-%m-%d)"
echo ""
echo "Current version: v${CURRENT_VERSION}"
echo "Next version:    ${TAG}"
echo "Notes mode:      ${NOTES_MODE}"

if git remote get-url origin >/dev/null 2>&1; then
  git fetch --tags --quiet 2>/dev/null || true
fi

if git rev-parse -q --verify "refs/tags/${TAG}" >/dev/null; then
  echo "Error: tag '${TAG}' already exists. Choose a newer version." >&2
  exit 1
fi

PREV_TAG="$(git describe --tags --abbrev=0 2>/dev/null || true)"
if [[ -n "$PREV_TAG" ]]; then
  RANGE="${PREV_TAG}..HEAD"
else
  RANGE="HEAD"
fi

RAW_COMMITS="$(git log "$RANGE" --no-merges --pretty=format:'- %s (%h)' || true)"

generate_git_notes() {
  local feats fixes others
  feats="$(git log "$RANGE" --no-merges --grep='^feat' --pretty=format:'- %s (%h)' || true)"
  fixes="$(git log "$RANGE" --no-merges --grep='^fix' --pretty=format:'- %s (%h)' || true)"
  others="$(git log "$RANGE" --no-merges --invert-grep --grep='^feat\|^fix\|^chore(release)' --pretty=format:'- %s (%h)' || true)"

  if [[ -n "$feats" ]]; then
    echo "### What's New"
    echo "$feats"
    echo ""
  fi
  if [[ -n "$fixes" ]]; then
    echo "### Fixes"
    echo "$fixes"
    echo ""
  fi
  if [[ -n "$others" ]]; then
    echo "### Other Changes"
    echo "$others"
    echo ""
  fi
  if [[ -z "$feats" && -z "$fixes" && -z "$others" ]]; then
    echo "Release ${TAG} of StreamLink Live."
  fi
}

generate_ai_notes() {
  local prompt out
  prompt="Write concise, user-friendly Markdown release notes for StreamLink Live ${TAG} based on these git commits. Group under '### What's New', '### Fixes', and '### Improvements' (omit empty sections). Return only the Markdown release notes with no preamble or top-level title.

Commits:
${RAW_COMMITS}"

  # 1. Prefer agy CLI
  if command -v agy >/dev/null 2>&1; then
    if out="$(agy --print --disable-slash-commands --output-format text --print-timeout 60s "$prompt" 2>/dev/null)" && [[ -n "${out// /}" ]]; then
      printf '%s\n' "$out"
      return 0
    fi
  fi

  # 2. Fallback: Gemini API
  if [[ -n "${GEMINI_API_KEY:-}" ]]; then
    node -e "
      const prompt = process.argv[1];
      fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' + encodeURIComponent(process.env.GEMINI_API_KEY), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      })
        .then((r) => r.json())
        .then((d) => {
          const text = d?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (!text) process.exit(1);
          process.stdout.write(text + '\n');
        })
        .catch(() => process.exit(1));
    " "$prompt" && return 0
  fi

  # 3. Fallback: OpenAI API
  if [[ -n "${OPENAI_API_KEY:-}" ]]; then
    node -e "
      const prompt = process.argv[1];
      fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
        body: JSON.stringify({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: prompt }] }),
      })
        .then((r) => r.json())
        .then((d) => {
          const text = d?.choices?.[0]?.message?.content?.trim();
          if (!text) process.exit(1);
          process.stdout.write(text + '\n');
        })
        .catch(() => process.exit(1));
    " "$prompt" && return 0
  fi

  # 4. Fallback: local Ollama
  if command -v ollama >/dev/null 2>&1; then
    local model="${OLLAMA_MODEL:-llama3.2}"
    printf '%s' "$prompt" | ollama run "$model" 2>/dev/null && return 0
  fi

  return 1
}

NOTES_SOURCE="git"
if [[ "$NOTES_MODE" == "ai" ]]; then
  echo "Generating release notes with AI (agy)..."
  if NOTES_CONTENT="$(generate_ai_notes)"; then
    NOTES_SOURCE="ai"
  else
    echo "Note: AI generator unavailable. Falling back to git commits." >&2
    NOTES_CONTENT="$(generate_git_notes)"
  fi
else
  NOTES_CONTENT="$(generate_git_notes)"
fi

echo ""
echo "--- Generated Release Notes (${TAG}, source: ${NOTES_SOURCE}) ---"
echo "$NOTES_CONTENT"
echo "---------------------------------------------------------------"

if [[ "$DRY_RUN" == true ]]; then
  echo "[dry-run] Would bump version to ${NEXT_VERSION}, update ${RELEASES_JSON}, commit, tag ${TAG}$([[ "$NO_PUSH" == false ]] && echo ", and push to origin")."
  exit 0
fi

if [[ -n "$(git status --porcelain)" ]]; then
  echo "Error: working tree has uncommitted changes. Commit or stash them before running ./release.sh." >&2
  exit 1
fi

# Update version files and prepend entry to apps/desktop/src/assets/releases.json
node -e "
const fs = require('node:fs');
const [next, tag, date, source, notes, releasesPath] = process.argv.slice(1);

for (const file of ['package.json', 'apps/desktop/package.json']) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  data.version = next;
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

const pyFile = 'apps/backend/main.py';
const py = fs.readFileSync(pyFile, 'utf8').replace(/^VERSION = \".*\"$/m, 'VERSION = \"' + next + '\"');
fs.writeFileSync(pyFile, py);

const menuFile = 'apps/desktop/src/components/MenuBar.tsx';
const menu = fs.readFileSync(menuFile, 'utf8').replace(/StreamLink Live v[0-9]+\.[0-9]+\.[0-9]+/, 'StreamLink Live v' + next);
fs.writeFileSync(menuFile, menu);

let list = [];
if (fs.existsSync(releasesPath)) {
  try { list = JSON.parse(fs.readFileSync(releasesPath, 'utf8')); } catch {}
}
list = [{ version: next, tag, date, source, notes: notes.trim() }, ...list.filter((r) => r.tag !== tag)];
fs.writeFileSync(releasesPath, JSON.stringify(list, null, 2) + '\n');
" "$NEXT_VERSION" "$TAG" "$RELEASE_DATE" "$NOTES_SOURCE" "$NOTES_CONTENT" "$RELEASES_JSON"

git add package.json apps/desktop/package.json apps/backend/main.py apps/desktop/src/components/MenuBar.tsx "$RELEASES_JSON"
git commit -m "chore(release): ${TAG}"
git tag -a "${TAG}" -m "Release ${TAG}"

echo ""
echo "Created commit and tag ${TAG}."

if [[ "$NO_PUSH" == false ]]; then
  BRANCH="$(git rev-parse --abbrev-ref HEAD)"
  git push origin "$BRANCH"
  git push origin "${TAG}"
  echo "Pushed ${BRANCH} and ${TAG} to origin. GitHub Actions will build and publish the release."
else
  echo "Skipped push (--no-push). Push when ready with:"
  echo "  git push origin HEAD && git push origin ${TAG}"
fi
