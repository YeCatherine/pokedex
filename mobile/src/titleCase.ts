/** "fern-lynx" -> "Fern Lynx". */
export const titleCase = (name: string) =>
  name
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
