export const PROCESS_QUESTIONS = [
  { key: "pq_date_marking", label: "Tarih markalaması var mı? Var ise güncel mi?" },
  { key: "pq_forms_present", label: "Üretim kontrol formu ve talimatlar mevcut mu?" },
  { key: "pq_machine_params", label: "Makine parametreleri formla uyumlu mu?" },
  { key: "pq_operator_knows", label: "Operatör kontrol noktalarını biliyor mu?" },
  { key: "pq_daily_maintenance", label: "Makine günlük bakımları yapılmış mı?" },
  { key: "pq_red_bin", label: "Ret parçalar kırmızı ret kutusuna atılmış mı?" },
  { key: "pq_alt_device", label: "Alternatif ölçüm cihazı kullanılıyor mu?" },
];

const sampleRows = [
  [-5, "A", "08:15", "LOT-2401", "Seribaşı/Üretimbaşı", "Ahmet Yılmaz", "OK", [0.04, -0.02], [5.01, 4.98], "ML-8801", "KABUL", "Mustafa Şahin", ""],
  [-5, "A", "11:20", "LOT-2401", "Proses Kontrol", "Ahmet Yılmaz", "OK", [0.08, 0.05], [5.05, 5.02], "ML-8801", "KABUL", "Mustafa Şahin", ""],
  [-5, "B", "15:10", "LOT-2401", "Seribaşı/Üretimbaşı", "Ayşe Demir", "OK", [-0.05, 0.01], [4.95, 4.99], "ML-8801", "KABUL", "Zeynep Arslan", ""],
  [-4, "A", "08:05", "LOT-2402", "Seribaşı/Üretimbaşı", "Ahmet Yılmaz", "OK", [0.12, 0.09], [5.11, 5.08], "ML-8801", "KABUL", "Mustafa Şahin", ""],
  [-4, "B", "15:30", "LOT-2402", "Proses Kontrol", "Ayşe Demir", "OK", [0.02, -0.06], [4.92, 4.97], "ML-8802", "KABUL", "Zeynep Arslan", "Hammadde lot değişimi yapıldı"],
  [-4, "C", "23:15", "LOT-2402", "Seribaşı/Üretimbaşı", "Mehmet Kaya", "OK", [-0.11, -0.04], [4.88, 4.91], "ML-8802", "KABUL", "Emre Yıldız", ""],
  [-3, "A", "08:30", "LOT-2403", "Seribaşı/Üretimbaşı", "Fatma Çelik", "OK", [0.15, 0.11], [5.14, 5.09], "ML-8802", "KABUL", "Mustafa Şahin", ""],
  [-3, "A", "11:45", "LOT-2403", "Proses Kontrol", "Fatma Çelik", "NOK", [0.34, 0.18], [5.16, 5.12], "ML-8802", "RED", "Mustafa Şahin", "1. göz boy sapması üst limiti aştı; enjeksiyon basıncı ayarlandı"],
  [-3, "B", "15:20", "LOT-2404", "Seribaşı/Üretimbaşı", "Ayşe Demir", "OK", [0.06, 0.02], [5.00, 5.03], "ML-8802", "KABUL", "Zeynep Arslan", "Basınç ayarı sonrası seribaşı onaylandı"],
  [-2, "A", "08:10", "LOT-2405", "Seribaşı/Üretimbaşı", "Ahmet Yılmaz", "OK", [-0.09, -0.03], [4.94, 4.96], "ML-8803", "KABUL", "Mustafa Şahin", ""],
  [-2, "B", "16:00", "LOT-2405", "Proses Kontrol", "Ayşe Demir", "OK", [0.05, 0.07], [5.04, 5.06], "ML-8803", "KABUL", "Zeynep Arslan", ""],
  [-2, "C", "23:25", "LOT-2405", "Son Kontrol", "Mehmet Kaya", "OK", [0.01, -0.02], [4.99, 5.01], "ML-8803", "KABUL", "Emre Yıldız", ""],
  [-1, "A", "08:20", "LOT-2406", "Seribaşı/Üretimbaşı", "Fatma Çelik", "OK", [0.10, 0.04], [5.07, 5.03], "ML-8803", "KABUL", "Mustafa Şahin", ""],
  [-1, "B", "15:40", "LOT-2406", "Proses Kontrol", "Ayşe Demir", "OK", [-0.14, -0.08], [4.76, 4.85], "ML-8803", "RED", "Zeynep Arslan", "Ø5 çap 1. göz alt limit altında; maça temizliği yapıldı"],
  [-1, "B", "17:10", "LOT-2406", "Seribaşı/Üretimbaşı", "Ayşe Demir", "OK", [0.03, 0.01], [4.98, 5.02], "ML-8803", "KABUL", "Zeynep Arslan", "Temizlik sonrası doğrulama"],
  [0, "A", "", "LOT-2407", "Seribaşı/Üretimbaşı", "Ahmet Yılmaz", "OK", [0.07, 0.03], [5.02, 5.00], "ML-8803", "KABUL", "Mustafa Şahin", ""],
];

function localDate(offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function localTime(date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function parseNumber(raw) {
  if (raw === null || raw === undefined || String(raw).trim() === "") return null;
  const normalized = String(raw).trim().replace(/\s/g, "").replace(",", ".");
  const value = Number(normalized);
  if (!Number.isFinite(value)) throw new TypeError(`Geçersiz sayısal değer: ${raw}`);
  return value;
}

export function formatNumber(value, decimals = 3) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "";
  return new Intl.NumberFormat("tr-TR", {
    maximumFractionDigits: decimals,
    useGrouping: false,
  }).format(Math.abs(Number(value)) < 1e-9 ? 0 : Number(value));
}

export function computeDeviation(lowerLimit, upperLimit, values) {
  const clean = values.map((value) => typeof value === "number" ? value : parseNumber(value)).filter((value) => value !== null);
  if (clean.length === 0) return { status: "EMPTY", deviation: null, display: "" };
  if (lowerLimit === null || upperLimit === null || lowerLimit === "" || upperLimit === "") {
    return { status: "OK", deviation: 0, display: "SAPMA YOK" };
  }

  const lower = Number(lowerLimit);
  const upper = Number(upperLimit);
  const maximum = Math.max(...clean);
  const minimum = Math.min(...clean);

  if (maximum > upper + 1e-9) {
    const deviation = Math.round(Math.max(maximum - upper, minimum < lower - 1e-9 ? lower - minimum : 0) * 1e6) / 1e6;
    return { status: "NOK", deviation, display: `+${formatNumber(deviation)}` };
  }
  if (minimum < lower - 1e-9) {
    const deviation = Math.round(-(lower - minimum) * 1e6) / 1e6;
    return { status: "NOK", deviation, display: formatNumber(deviation) };
  }
  return { status: "OK", deviation: 0, display: "SAPMA YOK" };
}

export function calculateOverallResult(visualResult, measurements, processAnswers) {
  const outOfSpec = measurements.some((measurement) =>
    computeDeviation(measurement.lowerLimit, measurement.upperLimit, measurement.values).status === "NOK");
  const processFailure = Object.values(processAnswers).some((answer) => answer === "NOK");
  return visualResult === "NOK" || outOfSpec || processFailure ? "RED" : "KABUL";
}

export function createSeedData() {
  const template = {
    id: "tpl-1",
    customer: "ROLLMECH",
    partNo: "D0CW1046",
    partName: "ERKEK KAMA",
    functionalClass: "Gövde / Bağlantı Elemanı",
    operation: "OP.30 PLASTİK ENJEKSİYON",
    material: "ENFLEX VU420 70A T2900 BK",
    revision: "01",
    visualCriteria: "Parçada eksik enjeksiyon, yanık veya çapak olmamalı",
    visualMethod: "Göz",
    visualFrequency: "Seribaşı-Üretimbaşı / 3 saat",
    characteristics: [
      { id: "dim-1", name: "Boy Sapması (-0,3 / +0,3)", lowerLimit: -0.3, upperLimit: 0.3, method: "LP010 KOMPRATÖR", cc: "CC", frequency: "Seribaşı-Üretimbaşı / 3 saat", eyeCount: 2 },
      { id: "dim-2", name: "Ø5 ±0,2", lowerLimit: 4.8, upperLimit: 5.2, method: "LP017 KUMPAS", cc: "CC", frequency: "Seribaşı-Üretimbaşı / 3 saat", eyeCount: 2 },
    ],
  };

  const todayTime = new Date();
  todayTime.setMinutes(todayTime.getMinutes() - 195);
  const records = sampleRows.map((row, index) => {
    const [dayOffset, shift, time, lot, controlType, operatorName, visualResult, lengthValues, diameterValues, materialLot, overallResult, inspectorName, explanation] = row;
    const recordTime = time || localTime(todayTime);
    const measurements = [
      { characteristicId: "dim-1", name: template.characteristics[0].name, lowerLimit: -0.3, upperLimit: 0.3, values: lengthValues },
      { characteristicId: "dim-2", name: template.characteristics[1].name, lowerLimit: 4.8, upperLimit: 5.2, values: diameterValues },
    ].map((measurement) => ({
      ...measurement,
      ...computeDeviation(measurement.lowerLimit, measurement.upperLimit, measurement.values),
    }));
    return {
      id: `record-${index + 1}`,
      templateId: template.id,
      recordDate: localDate(dayOffset),
      shift,
      recordTime,
      productionLot: lot,
      controlType,
      operatorName,
      visualResult,
      visualNote: "",
      materialLot,
      overallResult,
      inspectorName,
      explanation,
      measurements,
      processAnswers: Object.fromEntries(PROCESS_QUESTIONS.map((question) => [question.key, question.key === "pq_alt_device" ? "Kullanılmadı" : "OK"])),
      status: "completed",
    };
  });

  return {
    templates: [template],
    records,
    masters: {
      operators: ["Ahmet Yılmaz", "Ayşe Demir", "Mehmet Kaya", "Fatma Çelik"],
      inspectors: ["Mustafa Şahin", "Zeynep Arslan", "Emre Yıldız"],
      devices: ["LP010 KOMPRATÖR", "LP017 KUMPAS", "LP022 MİKROMETRE", "LP035 MİHENGİR / MASTAR"],
    },
    theme: "light",
  };
}
