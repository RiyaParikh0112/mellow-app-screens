# mellow app screens

This repo has the R1 design prototype of the mellow app. It is HTML, CSS and JavaScript that runs in a browser.

Use it as the design reference for layout, copy, states and flow. It is not production code. Build the real screens in the app codebase.

## Open the prototype

```sh
python3 -m http.server 8765
```

Then open http://localhost:8765/night.html. The phone frame fits a 430 x 900 window.

The same build is live at https://mellow-share.riyaparikh.chatgpt.site/night

## Go to one screen

Add `?at=<screen>` to the URL. Example: `night.html?at=cart`.

| Area | Screens |
| --- | --- |
| Onboarding | `open` `welcome` `update` `signin` `match` `order` `pick` `habits` `about` `times` `health` `consent` |
| Night loop | `evening` `today` `sounds` `brset` `breathe` `sleep` `lapse` `summary` `week` `bed` `checkin` `reminder` |
| Storefront | `shop` `search` `product` `reviews` `cart` `thanks` |
| Orders and account | `mymellow` `settings` `orders` `odetail` `morders` `link` |

## Preview states

Some screens have small buttons at the top. They show the edge cases.

- `orders`: default, Other statuses (payment pending, partly shipped, parcels, no tracking, cancelled), Empty, Hidden Apple email.
- `odetail`: open an order from `orders`. Each status shows its own detail.
- `cart`: default, Sold out, Price changed.
- `thanks`: Paid, Payment confirming.
- `health`: iPhone, Android, No Health Connect. The button opens a stand-in for the system permission sheet.
- `link`: code `999999` = too many tries. Code `333333` = email already linked to another account.

## Files

| File | What it has |
| --- | --- |
| `night.html` | All screens, one `<section data-s="...">` for each |
| `night.css` | All styles |
| `night.js` | Navigation, states and sample data |
| `mascots/mascot.js` | The cloud mascot and its faces |
| `assets/` | Product photos, logo, art |

## Rules from the design system

- Write "mellow" in lowercase. Use sentence case.
- Do not diagnose. Do not show a sleep score. Do not use emoji.
- No countdown timers or urgency in the shop.
- No store credit and no referral in v1.

## Updates

Riya updates this repo when the designs change. Pull to get the latest version.
