// Makes user text safe inside LIKE/ILIKE, so "%" and "_" are treated as plain characters.
const escapeLike = (value) => String(value).replace(/[\\%_]/g, '\\$&');

module.exports = { escapeLike };
