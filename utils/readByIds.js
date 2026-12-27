const PART = 200;

/** Reads rows for a list of numbers. A long list makes an address too long to send, so it goes in parts. */
const readByIds = async (ids, read) => {
  const unique = [...new Set(ids)];
  const parts = Array.from({ length: Math.ceil(unique.length / PART) }, (_, index) => unique.slice(index * PART, (index + 1) * PART));
  const answers = await Promise.all(parts.map((part) => read(part)));
  const failed = answers.find(({ error }) => error);
  if (failed) throw new Error(`Database error: ${failed.error.message}`);
  return answers.flatMap(({ data }) => data || []);
};

module.exports = { readByIds };
