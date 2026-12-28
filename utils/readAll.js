const PAGE = 1000;

/** The database gives at most 1000 rows for one question, so a long table is read in pages. */
const readAll = async (question) => {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await question().order('id', { ascending: true }).range(from, from + PAGE - 1);
    if (error) throw new Error(`Database error: ${error.message}`);
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
};

module.exports = { readAll };
