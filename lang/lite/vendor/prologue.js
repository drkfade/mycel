// Direct calls, not f.apply wrappers: QuickJS has no JIT, and path.normalize calls these once per character.
const ArrayPrototypeIncludes = (a, v) => a.includes(v), ArrayPrototypeJoin = (a, s) => a.join(s),
  ArrayPrototypePush = (a, ...v) => a.push(...v), ArrayPrototypeSlice = (a, s, e) => a.slice(s, e),
  FunctionPrototypeBind = (f, t, ...a) => f.bind(t, ...a), StringPrototypeCharCodeAt = (s, i) => s.charCodeAt(i),
  StringPrototypeIncludes = (s, v, p) => s.includes(v, p), StringPrototypeIndexOf = (s, v, p) => s.indexOf(v, p),
  StringPrototypeLastIndexOf = (s, v, p) => (p === undefined ? s.lastIndexOf(v) : s.lastIndexOf(v, p)),
  StringPrototypeRepeat = (s, n) => s.repeat(n), StringPrototypeReplace = (s, a, b) => s.replace(a, b),
  StringPrototypeSlice = (s, a, b) => s.slice(a, b), StringPrototypeSplit = (s, a, n) => s.split(a, n),
  StringPrototypeToLowerCase = (s) => s.toLowerCase(), StringPrototypeToUpperCase = (s) => s.toUpperCase();
const CHAR_UPPERCASE_A = 65, CHAR_LOWERCASE_A = 97, CHAR_UPPERCASE_Z = 90, CHAR_LOWERCASE_Z = 122, CHAR_DOT = 46,
  CHAR_FORWARD_SLASH = 47, CHAR_BACKWARD_SLASH = 92, CHAR_COLON = 58, CHAR_QUESTION_MARK = 63;
const validateString = (v, name) => { if (typeof v !== 'string') throw new TypeError(`The "${name}" argument must be of type string. Received ${typeof v}`); };
const validateObject = (v, name) => { if (v === null || typeof v !== 'object') throw new TypeError(`The "${name}" argument must be of type object`); };
const isWindows = process.platform === 'win32';
const lazyMatchGlobPattern = () => { throw new Error('path.matchesGlob is not available in the Mycel light runtime'); };
