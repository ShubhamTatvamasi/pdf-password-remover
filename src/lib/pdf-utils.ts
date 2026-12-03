export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return 'Unknown size';
  if (bytes < 1024) return `${bytes} B`;

  const units = ['KB', 'MB', 'GB'] as const;
  let value = bytes / 1024;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits).replace(/\.0+$|(\.\d*[1-9])0+$/, '$1')} ${units[unitIndex]}`;
}

export function unlockedFileName(fileName: string): string {
  const cleanName = fileName.replace(/[\\/:*?"<>|]/g, '_').trim();
  const withoutExtension = cleanName.replace(/\.pdf$/i, '');
  const baseName = withoutExtension || 'document';
  return `${baseName}-unlocked.pdf`;
}

export function pageCountLabel(count: number | null): string {
  if (count === null) return 'Page count unavailable';
  return `${count} ${count === 1 ? 'page' : 'pages'}`;
}
