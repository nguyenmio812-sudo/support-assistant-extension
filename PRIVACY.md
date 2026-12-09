# Data flow and privacy

When an agent explicitly clicks **Tóm tắt**, the extension reads the recognized conversation region on an HTTPS `crisp.chat` page. Before sending text to the selected AI provider, it applies best-effort redaction for email addresses, phone numbers, and common token formats. Redaction is not guaranteed to find every type of personal or confidential data.

The extension sends conversation text only to the provider selected in Settings: OpenAI or Anthropic Claude. It sends issue keys and requested fields to the configured Jira Cloud tenant for tracking. Issue tracking data and credentials are stored locally in the browser profile.

The extension does not intentionally send analytics or telemetry. Agents must preview the detected source and must not process conversations unless company policy permits the selected OpenAI or Anthropic API project to receive that customer data.

Follow-up links, notes and UTC deadlines are stored locally in the current browser profile. Scheduling a reminder does not send notes or conversation text to Crisp, Jira or either AI provider. Desktop notifications are optional and use generic text without customer names, links or notes. Clicking a notification opens the saved Crisp link in the browser. Reload keeps existing records; uninstalling the extension may remove local data. Follow-up data is not synchronized across devices.

Production use requires documented retention rules, vendor approval, access control, credential rotation, and an authenticated backend proxy.
