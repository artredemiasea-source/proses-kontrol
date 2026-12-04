export function planTemplateDeletion(database, templateId) {
  const template = database.templates.find((item) => item.id === templateId);
  if (!template) return null;

  const relatedRecords = database.records.filter((record) => record.templateId === templateId);
  const templates = database.templates.filter((item) => item.id !== templateId);
  const records = database.records.filter((record) => record.templateId !== templateId);
  const candidateAssetIds = new Set([
    template.drawingAssetId,
    template.originalDrawingAssetId,
    ...relatedRecords.map((record) => record.drawingAssetId),
  ].filter(Boolean));
  const remainingAssetIds = new Set([
    ...templates.flatMap((item) => [item.drawingAssetId, item.originalDrawingAssetId]),
    ...records.map((record) => record.drawingAssetId),
  ].filter(Boolean));
  const auditPrefix = `${template.partNo} ·`;
  const auditLogs = (database.auditLogs || []).filter((entry) => {
    const detail = String(entry.detail || "");
    return detail !== template.partNo && !detail.startsWith(auditPrefix);
  });

  return {
    template,
    recordCount: relatedRecords.length,
    unusedAssetIds: [...candidateAssetIds].filter((id) => !remainingAssetIds.has(id)),
    database: { ...database, templates, records, auditLogs },
  };
}
