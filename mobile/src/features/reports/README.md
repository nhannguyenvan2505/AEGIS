# Field reports

`reportData.ts` is the data boundary. It reads `GET /farm/plots/{id}/report?from=YYYY-MM-DD&to=YYYY-MM-DD` with the signed-in token (see `backend/docs/API.md`). The report needs a session; there is no preview or sample data.

- `toReportData` refuses an answer for another plot or period. The screen also drops stale answers by `reportKey(input)`.
- Environment figures are daily average/lowest/highest temperature (°C) and air humidity (%) from the plot's ESP32 readings. Days without readings are left out; nothing is filled in.
- Leaf wetness is not measured and risk forecasts are not stored, so both are shown as "no data".
- Image diagnoses belong to the whole account, not to the selected plot, and are labelled so. A suspicion is not a confirmed disease case.
- Timestamps are ISO instants; reports display UTC+7. The period is limited to 90 days. Each chart and the PDF daily table show at most seven representative days; period statistics use every day with readings.
- `reportDocument.ts` builds a two-page PDF HTML document and a five-sheet OOXML workbook from the same report snapshot. `reportExport.ts` writes files to the app cache and opens the system share sheet only after the user requests export.
- Only PDF export is exposed in the UI. Excel was deferred at the user's request; the workbook helper is retained for a later iteration.
- `components/` contains presentation only. Selecting another field or period changes all report sections and exports together.
