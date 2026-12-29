// The showcase's attachments. PDFs are written here, so they open in any viewer and match what the mail says.
import type { DemoPart } from "../scenario.ts";
import { base64Latin1 } from "../text.ts";
import { IMAGES } from "./images.ts";

type Line = string | { h: string } | { gap: true };

const WIDTH = 92;

function wrap(s: string): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of s.split(" ")) {
    if (line && line.length + word.length + 1 > WIDTH) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  return [...out, line];
}

/** A one-page-per-46-lines A4 document in Helvetica. Text must be Latin-1. */
export function pdf(title: string, lines: readonly Line[]): string {
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);
  const rows: { text: string; font: string; size: number }[] = [
    { text: title, font: "F2", size: 18 },
    { text: "", font: "F1", size: 11 },
  ];
  for (const l of lines) {
    if (typeof l === "string") for (const text of wrap(l)) rows.push({ text, font: "F1", size: 10.5 });
    else if ("h" in l) rows.push({ text: "", font: "F1", size: 6 }, { text: l.h, font: "F2", size: 11.5 });
    else rows.push({ text: "", font: "F1", size: 10.5 });
  }
  const PER_PAGE = 46;
  const pages: (typeof rows)[] = [];
  for (let i = 0; i < rows.length; i += PER_PAGE) pages.push(rows.slice(i, i + PER_PAGE));
  const kids = pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  pages.forEach((page, i) => {
    let y = 780;
    const text = page
      .map((r) => {
        y -= r.size * 1.5;
        return r.text ? `BT /${r.font} ${r.size} Tf 56 ${y.toFixed(1)} Td (${esc(r.text)}) Tj ET` : "";
      })
      .filter(Boolean)
      .concat(`BT /F1 9 Tf 56 40 Td (Page ${i + 1} of ${pages.length}) Tj ET`)
      .join("\n");
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${6 + i * 2} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>`,
      `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    );
  });
  let out = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return base64Latin1(out);
}

const document = (filename: string, title: string, lines: readonly Line[]): DemoPart => ({
  filename,
  mimeType: "application/pdf",
  base64: pdf(title, lines),
});
const photo = (filename: string, url: string): DemoPart => ({
  filename,
  mimeType: "image/jpeg",
  base64: url.slice(url.indexOf(",") + 1),
});

export const FILES = {
  agreement: document("Halden Press agreement, final.pdf", "Agreement on design services", [
    "between Halden Press AG, Basel (the Publisher), and Northlight Studio, Zurich (the Studio).",
    { h: "1. Subject" },
    "The Studio designs the series Small Histories: covers and inside pages for six titles in 2027.",
    { h: "2. Schedule" },
    "Work starts on 11 January 2027. First proofs are due on 12 March, the completed files on 28 May.",
    { h: "3. Cooperation" },
    "The Publisher answers questions on content within five working days. Two rounds of changes are included.",
    { h: "4. Fee" },
    "The fee is CHF 24,450 without VAT.",
    { h: "5. Payment" },
    "One third is due at the start, one third with the first proofs, and one third on completion. Invoices are payable within 30 days.",
    { h: "6. Credit" },
    "The Studio is named in the imprint of every title and may show the work after publication.",
    { h: "7. Rights" },
    "7.1 The Studio confirms that the designs are its own work, and that all typefaces and images are licensed.",
    "7.2 All rights of use in the designs pass to the Publisher on delivery.",
    "7.3 Sketches and designs that are not used stay with the Studio.",
    { h: "8. Ending the agreement" },
    "Either side may end the agreement in writing with 60 days' notice. Work done until then is paid.",
    { h: "9. Law" },
    "Swiss law applies. The place of jurisdiction is Basel.",
    { gap: true },
    "Basel, 23 December 2026                              Zurich, ____________________",
    { gap: true },
    "Halden Press AG                                              Northlight Studio",
  ]),
  ticket: document("Tickets Zurich Basel.pdf", "Alpine Rail: 2 return tickets", [
    "Zurich HB to Basel SBB and back",
    "Tuesday 5 January 2027, valid on any train that day",
    "Second class, half fare",
    { gap: true },
    "Traveller 1: Sami Brandt",
    "Traveller 2: Priya Nair",
    { gap: true },
    "Total paid: CHF 71.20",
    "Ticket numbers: AR 5520 8841 and AR 5520 8842",
  ]),
  estimate: document("Kumo first quarter estimate.pdf", "Estimate for the first quarter of 2027", [
    "Northlight Studio for Kumo Travel",
    { h: "January" },
    "Launch support and small fixes, 8 days: CHF 9,600",
    { h: "February" },
    "Second round of testing with 12 travellers, 6 days: CHF 7,200",
    { h: "March" },
    "Changes after testing, 9 days: CHF 10,800",
    { gap: true },
    "Total without VAT: CHF 27,600",
  ]),
  proposal: document("Museum guide proposal.pdf", "A guide for the Museum of Paper", [
    "Proposal by Northlight Studio, December 2026",
    { h: "What visitors get" },
    "A guide that runs in the browser of their own phone: a map, audio for each room, and nothing to install.",
    { h: "What we do" },
    "Design, texts for the interface, the build, and two test days with visitors.",
    { h: "Dates" },
    "Demo on 22 December, test days in February, opening with the exhibition on 9 April 2027.",
    { h: "Fee" },
    "CHF 31,000 without VAT, in three parts.",
  ]),
  invoice: document("Invoice 2026-131.pdf", "Invoice 2026-131", [
    "Northlight Studio, Zurich",
    "To: Halden Press AG, Basel",
    "Your order number: HP-4482",
    { gap: true },
    "Cover studies for Small Histories, November 2026: CHF 8,150.00",
    { gap: true },
    "Payable within 30 days.",
  ]),
  lease: document("Lease extension.pdf", "Extension of the lease", [
    "Flat at Idastrasse, third floor right, Zurich",
    { gap: true },
    "The lease is extended by two years, until 31 March 2029. The rent stays the same: CHF 2,140 a month including heating.",
    { gap: true },
    "Tenant: Sami Brandt",
    "Landlord: Albrecht Homes, Stefan Albrecht",
  ]),
  cards: document("Business cards, proof 2.pdf", "Business cards, second proof", [
    "Format 85 x 55 mm, black on 600 g cotton paper, edges uncoated.",
    { gap: true },
    "Sami Brandt",
    "Northlight Studio, Zurich",
    "sami@northlight.example.com",
  ]),
  policy: document("Household policy 2027.pdf", "Household insurance 2027", [
    "Policy holder: Sami Brandt",
    "Sum insured: CHF 60,000. Your own share per case: CHF 200.",
    "Premium for 2027: CHF 312.00, due on 31 January.",
  ]),
  itinerary: document("Itinerary Lisbon.pdf", "Itinerary: Zurich to Lisbon and back", [
    "Booking NW7K2Q",
    { gap: true },
    "Thursday 11 February 2027, 09:40 to 11:35: Zurich to Lisbon, NW 418",
    "Monday 15 February 2027, 17:20 to 21:05: Lisbon to Zurich, NW 421",
    { gap: true },
    "Sami Brandt, 1 cabin bag. Total: CHF 268.40",
  ]),
  party: photo("Party.jpg", IMAGES.party),
  ridge: photo("View from the hut.jpg", IMAGES.ridge),
} satisfies Record<string, DemoPart>;
