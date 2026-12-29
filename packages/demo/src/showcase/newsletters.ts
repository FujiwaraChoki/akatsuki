// The two HTML letters: one with real layout, one with remote images. Sanitised like the worker's output, so
// remote images are `data-akatsuki-src`. The colours below are the senders' own, as in any newsletter.
import { IMAGES } from "./images.ts";

const p = "margin:0 0 18px;font-size:17px;line-height:1.6";

export const MARGINS_HTML = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f3ec"><tbody><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fffdf8;color:#26221c;font-family:Georgia,'Times New Roman',serif"><tbody>
<tr><td style="padding:36px 40px 20px;border-bottom:1px solid #d9d2c3">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tbody><tr><td style="font-size:30px;letter-spacing:-0.5px;white-space:nowrap">Margins</td><td align="right" style="font-size:14px;color:#6d6557">Issue 41, December 2026</td></tr></tbody></table></td></tr>
<tr><td style="padding:36px 40px 8px"><h1 style="margin:0 0 16px;font-size:36px;line-height:1.15;font-weight:400">The case for a slower homepage</h1>
<p style="${p}">In spring, three small publishers did something their analytics teams advised against. They took the carousel, the ticker and the row of six teasers off the front page, and put one story there. One a day, chosen by a person.</p>
<p style="${p}">We went back in November to see how it went.</p></td></tr>
<tr><td style="padding:8px 40px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #d9d2c3;border-bottom:1px solid #d9d2c3"><tbody><tr>
<td width="50%" style="padding:20px 20px 20px 0"><div style="font-size:34px">4% fewer</div><div style="font-size:15px;color:#6d6557">visits to the front page</div></td>
<td width="50%" style="padding:20px 0 20px 20px;border-left:1px solid #d9d2c3"><div style="font-size:34px">31% longer</div><div style="font-size:15px;color:#6d6557">time spent reading per visit</div></td></tr></tbody></table></td></tr>
<tr><td style="padding:28px 40px 8px"><h2 style="margin:0 0 12px;font-size:24px;font-weight:400">What the editors said</h2>
<p style="${p}">All three told us the same thing: the design took a week, and the choosing never stops. With six slots nobody has to decide which story matters most. With one, somebody does, every morning, and has to stand by it.</p>
<blockquote style="margin:0 0 20px;padding:0 0 0 20px;border-left:2px solid #26221c;font-size:20px;line-height:1.45;font-style:italic">We used to ask what fits in the slot. Now we ask what we would tell a friend.</blockquote>
<p style="${p}">One of them went back. Their readers come for the football results, and a front page without results was a front page without a point. That is a good reason, and it took them a month to admit it.</p>
<h2 style="margin:28px 0 12px;font-size:24px;font-weight:400">If you want to try it</h2>
<ol style="margin:0 0 20px;padding-left:22px;font-size:17px;line-height:1.6"><li>Do it for thirty days and say so on the page.</li><li>Keep the old front page one click away.</li><li>Measure reading, not visits.</li><li>Decide beforehand what would make you stop.</li></ol>
<p style="margin:0 0 32px"><a href="https://margins.example.com/41" style="display:inline-block;padding:12px 20px;background:#26221c;color:#fffdf8;text-decoration:none;font-size:16px">Read the full piece</a></p></td></tr>
<tr><td style="padding:24px 40px 36px;border-top:1px solid #d9d2c3;font-size:14px;line-height:1.6;color:#6d6557">Margins is a letter about reading, twice a month. This is the last one of the year. We are back on 14 January.<br><a href="https://margins.example.com/preferences" style="color:#6d6557">Change what you receive</a> or <a href="https://margins.example.com/unsubscribe" style="color:#6d6557">unsubscribe</a>.</td></tr>
</tbody></table></td></tr></tbody></table>`;

const walk = (title: string, text: string) =>
  `<h2 style="margin:24px 0 6px;font-size:20px;font-weight:600">${title}</h2><p style="margin:0 0 14px;font-size:16px;line-height:1.55">${text}</p>`;

export const ON_FOOT_HTML = `<div style="max-width:560px;margin:0 auto;padding:24px 16px;font-family:Helvetica,Arial,sans-serif;color:#1d2b2a">
<p style="margin:0 0 20px;font-size:18px;font-weight:700">Zurich on Foot</p>
<p style="margin:0 0 20px"><img alt="Snow on a ridge above the lake at sunrise" width="560" height="350" style="width:100%;height:auto" data-akatsuki-src="${IMAGES.ridge}"></p>
<h1 style="margin:0 0 12px;font-size:28px;line-height:1.2">Five walks for the quiet week</h1>
<p style="margin:0 0 14px;font-size:16px;line-height:1.55">Between Christmas and New Year the city empties and the paths are yours. All five start at a tram stop, none needs special shoes, and each ends somewhere warm.</p>
${walk("1. The lake, from Tiefenbrunnen", "Fifty minutes, flat all the way. Go at four, when the light turns, and take the tram back.")}
${walk("2. Up through the vineyards to Höngg", "An hour and ten. Steep for five minutes, then never again. The bakery at the church is open on the 28th.")}
${walk("3. Along the Sihl to Leimbach", "Ninety minutes under trees. The quietest of the five, and the one for a talk that needs time.")}
<p style="margin:20px 0"><img alt="Warm lights in a window at dusk" width="560" height="350" style="width:100%;height:auto" data-akatsuki-src="${IMAGES.party}"></p>
${walk("4. The Zürichberg loop", "Two hours, mostly forest. If it snows this week, this is where it stays.")}
${walk("5. From Altstetten to the old brickworks", "An hour, half of it industrial and all of it interesting. Bring a camera.")}
<p style="margin:28px 0 0;padding-top:16px;border-top:1px solid #cfd8d6;font-size:13px;line-height:1.5;color:#5a6b69">You receive this letter once a month because you signed up on our site. <a href="https://zurichonfoot.example.org/unsubscribe" style="color:#5a6b69">Unsubscribe</a></p>
</div>`;
