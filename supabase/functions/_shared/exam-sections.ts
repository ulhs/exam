export const examSections: Record<string, Record<string, string>> = {
  "7": { salazar: "Salazar", balunto: "Balunto" },
  "8": { cuachon: "Cuachon", diama: "Diama" },
  "9": { aguas: "Aguas", laogan: "Laogan" },
  "10": { capili: "Capili" },
  "11": { academics: "Academics", techpro: "TechPro" },
  "12": { humss: "HUMSS", fcs: "FCS", css: "CSS" },
};

export const examGrades = new Set(Object.keys(examSections));

export function isValidExamSection(grade: string, section: string) {
  if (section === "general") return ["7", "8", "9", "10"].includes(grade);
  return Boolean(examSections[grade]?.[section]);
}

export function examStoragePrefix(grade: string, subjectCode: string, section: string) {
  const gradePath = `grade${grade}`;
  return section === "general"
    ? `${gradePath}/${subjectCode}`
    : `${gradePath}/${subjectCode}/${section}`;
}

export function legacyExamPaths(
  grade: string,
  subjectCode: string,
  section: string,
  term: number,
  fileName: string,
) {
  const sectionPath = section === "general" ? "" : `/${section}`;
  const prefixes = [`grade${grade}${sectionPath}`];
  if (grade === "9" && subjectCode === "tle") prefixes.unshift(`grade9-tle${sectionPath}`);
  return prefixes.flatMap((prefix) => [
    `${prefix}/term${term}/${fileName}`,
    ...(term === 1 ? [`${prefix}/${fileName}`] : []),
  ]);
}
