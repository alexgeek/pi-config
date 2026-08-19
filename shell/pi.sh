# Source from your profile:  . ~/Documents/pi/shell/pi.sh
#
# Functions, not aliases — aliases cannot forward arguments.

# Resolve the repo from this script's own location, so the repo can be moved
# or cloned anywhere without editing a hardcoded path.
if [ -n "${ZSH_VERSION:-}" ]; then
	_pi_src="${(%):-%x}"
else
	_pi_src="${BASH_SOURCE[0]}"
fi
_PI_REPO="$(cd "$(dirname "$_pi_src")/.." && pwd)"
unset _pi_src

# spi — run pi in the container, with the current directory as its working tree.
# PI_WORKDIR must be absolute: compose resolves relative volume paths against the
# compose file's directory, not the caller's, which would mount the wrong tree.
spi() {
	PI_WORKDIR="$PWD" docker compose -f "$_PI_REPO/compose.yaml" run --rm pi "$@"
}
