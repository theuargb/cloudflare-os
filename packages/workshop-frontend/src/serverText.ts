// The fixed English texts the backend and the bundled blueprints store or send. The ui-locale plugin
// translates string values but never property names, so the map leads from the text as sent to the
// text in the page's language; without a locale build both sides are the same.

const SERVER_TEXTS: Record<string, string> = {
  // Titles something keeps until it is renamed.
  'Untitled Workspace': 'Untitled Workspace',
  'Untitled Gadget': 'Untitled Gadget',
  'New Chat': 'New Chat',
  // The bundled output formats (packages/bundled-blueprints).
  'Doc': 'Doc',
  'Docs': 'Docs',
  'Sheet': 'Sheet',
  'Sheets': 'Sheets',
  'Slides': 'Slides',
  'Workspace Docs': 'Workspace Docs',
  'Workspace Sheets': 'Workspace Sheets',
  'Workspace Slides': 'Workspace Slides',
  'Use to write, format, and edit rich text documents interactively or with natural language.':
    'Use to write, format, and edit rich text documents interactively or with natural language.',
  'Use to write, format, and edit spreadsheets interactively or with natural language.':
    'Use to write, format, and edit spreadsheets interactively or with natural language.',
  'Use to build slide decks with your corporate style interactively or with natural language. Once you create your own slides, add connections to build slides with text and charts powered by real data.':
    'Use to build slide decks with your corporate style interactively or with natural language. Once you create your own slides, add connections to build slides with text and charts powered by real data.',
  // What the deployment's admin connection reads (workshop-backend's admin-gatekeeper.ts).
  'Read admin settings': 'Read admin settings',
  "Read this deployment's admin settings.": "Read this deployment's admin settings.",
  'List users': 'List users',
  "List this deployment's users.": "List this deployment's users.",
  'List workspaces': 'List workspaces',
  "List this deployment's workspaces.": "List this deployment's workspaces.",
  'List feedback reports': 'List feedback reports',
  "List this deployment's feedback reports.": "List this deployment's feedback reports.",
  'Read a feedback report': 'Read a feedback report',
  'Read the admin audit log': 'Read the admin audit log',
  // The names of the values such a read was given.
  'Options': 'Options',
  'Reason': 'Reason',
  'User': 'User',
  'Workspace': 'Workspace',
  // Why someone is kept out of a workspace (overseer.ts, observer-ledger.ts, admin-gatekeeper.ts).
  'This account is no longer connected.': 'This account is no longer connected.',
  'Only a deployment admin can see what this connection reads.':
    'Only a deployment admin can see what this connection reads.',
  'You must connect an account for every service this workspace uses in order to open it.':
    'You must connect an account for every service this workspace uses in order to open it.',
  'This workspace could not confirm that you are permitted to observe all of the data it has accessed:':
    'This workspace could not confirm that you are permitted to observe all of the data it has accessed:',
}

/** `text` in the page's language when it is one of the server's fixed texts, else as it is. */
export function serverText(text: string): string {
  return Object.hasOwn(SERVER_TEXTS, text) ? SERVER_TEXTS[text]! : text
}

/** A refusal in the page's language: its first line, and the reason that ends each "<connection> — <reason>" line. */
export function serverRefusal(message: string): string {
  return message.split('\n').map(line => {
    const reason = line.lastIndexOf(' — ')
    return reason === -1 ? serverText(line) : line.slice(0, reason + 3) + serverText(line.slice(reason + 3))
  }).join('\n')
}
