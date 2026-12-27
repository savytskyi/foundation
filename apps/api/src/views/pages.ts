import { escapeHtml } from '../utils/escapeHtml';

/** The few pages the API serves itself, for people who open a link outside the apps. */
function page(title: string, style: string, body: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <title>${escapeHtml(title)}</title>
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
${style}
  </style>
</head>
<body>
${body}
</body>
</html>`;
}

const CONFIRMATION_STYLE = `    body {
      font-family: Arial, sans-serif;
      display: flex;
      justify-content: center;
      align-items: center;
      height: 100vh;
      margin: 0;
      background-color: #f5f5f5;
    }
    .container {
      text-align: center;
      padding: 40px;
      background-color: white;
      border-radius: 8px;
      box-shadow: 0 2px 10px rgba(0,0,0,0.1);
      max-width: 400px;
    }
    .success-icon {
      color: #4CAF50;
      font-size: 64px;
      margin-bottom: 20px;
    }
    h1 {
      color: #333;
      margin-bottom: 10px;
    }
    p {
      color: #666;
      line-height: 1.5;
    }
    .button {
      display: inline-block;
      margin-top: 20px;
      padding: 12px 24px;
      background-color: #4361EE;
      color: white;
      text-decoration: none;
      border-radius: 6px;
      transition: background-color 0.3s;
    }
    .button:hover {
      background-color: #3F37C9;
    }`;

const LEGAL_STYLE = `    body { font-family: Arial, sans-serif; padding: 20px; max-width: 800px; margin: 0 auto; }
    h1 { color: #333; }
    h2 { color: #666; }
    p { line-height: 1.6; }`;

export function renderConfirmationPage(title: string, text: string): string {
  return page(title, CONFIRMATION_STYLE, `  <div class="container">
    <div class="success-icon">✓</div>
    <h1>${escapeHtml(title)}!</h1>
    <p>${escapeHtml(text)}</p>
    <a href="${escapeHtml(process.env.FRONTEND_URL || '/')}" class="button">Go to App</a>
  </div>`);
}

/** Replace the text, and write the real date of the last change, before you go live. */
export function renderLegalPage(title: string): string {
  return page(title, LEGAL_STYLE, `  <h1>${escapeHtml(title)}</h1>
  <p>Last updated: not published yet</p>
  <p>Your ${escapeHtml(title.toLowerCase())} content goes here...</p>`);
}
