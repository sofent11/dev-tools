export const createVersionedScratchpadName = (name: string, existingNames: Set<string>) => {
  if (!existingNames.has(name)) return name;

  const extensionMatch = name.match(/(\.[^./\\]+)$/);
  const extension = extensionMatch?.[1] || '';
  const stem = extension ? name.slice(0, -extension.length) : name;
  let index = 2;
  let candidate = `${stem} (${index})${extension}`;

  while (existingNames.has(candidate)) {
    index += 1;
    candidate = `${stem} (${index})${extension}`;
  }

  return candidate;
};
