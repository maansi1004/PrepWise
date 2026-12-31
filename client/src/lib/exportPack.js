// Portable Markdown & JSON export helpers for any folder or cross-workspace library view.

export function buildMarkdownExport(packTitle, resources = []) {
  const lines = [
    `# ${packTitle}`,
    `> Exported from PrepAll · ${resources.length} resource${resources.length === 1 ? '' : 's'} · ${new Date().toISOString().slice(0, 10)}`,
    '',
  ];

  for (const r of resources) {
    const path =
      r.category?.subject?.name && r.category?.name
        ? `${r.category.subject.name} → ${r.category.name}`
        : null;
    const pinMark = r.pinned ? ' ★' : '';
    lines.push(`## ${r.title}${pinMark}`);
    const metaBits = [];
    if (r.topic) metaBits.push(`**Tag:** \`${r.topic}\``);
    if (path) metaBits.push(`**Folder:** ${path}`);
    if (r.fileName) metaBits.push(`**File:** ${r.fileName}`);
    if (metaBits.length) lines.push(metaBits.join(' · '));
    if (r.url) lines.push(`- **Link:** ${r.url}`);
    if (r.summary) {
      lines.push('');
      lines.push(`> **AI Summary:** ${r.summary}`);
    }
    if (r.content) {
      lines.push('');
      lines.push(r.content);
    }
    lines.push('', '---', '');
  }

  return lines.join('\n');
}

export function buildJsonExport(packTitle, resources = []) {
  const clean = resources.map((r) => ({
    id: r.id,
    title: r.title,
    topic: r.topic || null,
    pinned: Boolean(r.pinned),
    content: r.content || null,
    summary: r.summary || null,
    url: r.url || null,
    fileName: r.fileName || null,
    mimeType: r.mimeType || null,
    folder:
      r.category?.subject?.name && r.category?.name
        ? `${r.category.subject.name} / ${r.category.name}`
        : null,
    createdAt: r.createdAt || null,
  }));
  return JSON.stringify(
    {
      title: packTitle,
      exportedAt: new Date().toISOString(),
      count: clean.length,
      resources: clean,
    },
    null,
    2,
  );
}

export function downloadTextFile(filename, text, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
