/**
 * Refuse custom runner/agent commands that inject Docker (or equivalent)
 * privilege / host-mount flags. CLI `--agent-cmd` / `--runner-cmd` still
 * execute user-supplied programs, but host-takeover docker parameters are
 * never forwarded from Studio and are blocked even on the CLI.
 */
const UNSAFE_DOCKER = /(?:^|[\s;|&`$(){}])docker(?:\.exe)?(?:\s|$)|--privileged\b|--pid=host\b|--network=host\b|--userns=host\b|--ipc=host\b|--uts=host\b|--cap-add\b|--security-opt\b|-v(?:\s+|=)\/:|--volume(?:\s+|=)\/:|--mount\s+[^\n]*destination=\/(?:\s|,|$)|--device(?:\s+|=)\/dev\//i;

export function findUnsafeDockerParams(cmd) {
  const text = String(cmd || '');
  const m = text.match(UNSAFE_DOCKER);
  return m ? m[0].trim() : null;
}

export function assertSafeCustomCommand(cmd, label = 'custom command') {
  const hit = findUnsafeDockerParams(cmd);
  if (hit) {
    throw new Error(
      `Refusing ${label}: docker privilege/host-mount parameter ${JSON.stringify(hit)} is blocked. ` +
        'Custom agents must not pass --privileged, host namespaces, or bind-mount /.',
    );
  }
}
