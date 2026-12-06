// Input guards shared by the Bun scripts in scripts/.

// A mistake in the arguments prints one line, not the stack trace runMain gives an unexpected error.
export const rejectInput = <T>(check: () => T): T => {
  try {
    return check();
  } catch (err) {
    console.error(`error: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
};

// citty ignores unknown flags; this keeps a script failing closed on them. `allowed` lists the flags
// as typed (`--only`); the `--flag=value` form is matched by its name.
export const rejectUnknownFlags = (rawArgs: string[], allowed: string[]) => {
  const unknown = rawArgs.find(
    (arg) => arg.startsWith("-") && !allowed.includes(arg.split("=")[0]!),
  );
  if (unknown) throw new Error(`Unknown option: ${unknown}`);
};
