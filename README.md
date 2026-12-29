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
| Onboarding | `open` `welcome` `signin` `match` `order` `pick` `habits` `about` `times` `health` `consent` |
| Evening and night | `evening` `winddown` `reminder` `brset` `breathe` `sleep` `lapse` |
| Morning | `mornote` `morning` `summary` `week` `bed` `today` `checkin` |
| Always there | `sounds` |
| Journal and sleep data | `journal` `hdata` |
| Storefront | `shop` `search` `product` `reviews` `cart` `thanks` |
| Orders and account | `mymellow` `settings` `orders` `odetail` `morders` `link` |

## Time of day

The whole app takes one theme from the time the app opens. Shop, Sounds and You follow it too.

| Time | Theme | Home opens on |
| --- | --- | --- |
| 5 am to 11 am | Morning: peach | `today` ("Morning, Maya") |
| 11 am to 5 pm | Day: cream | `today` ("Good afternoon, Maya") |
| 5 pm to wind-down | Evening: lavender | `evening` |
| Wind-down to 5 am | Night: plum | `winddown`. The Shop tab is hidden until morning. |

The night story moves the time on: wind-down makes it night, and the morning screen makes it morning.

To preview a time, add `&tod=morning`, `day`, `evening` or `night` to the URL, or use the Morning / Day / Evening / Night buttons at the bottom right. Example: `night.html?at=sounds&tod=night`.

## Product options

Every product has all the colours and sizes from mellowsleep.com, with the price, compare-at price and stock of each variant. Colour is a row of swatches. The first photo changes to the chosen colour. A sold-out colour has a slash through it.

## Preview states

Some screens have small "Preview" buttons. They show the edge cases.

- `match`: Found, No match, Slow, Offline, Server error.
- `order`: Found, Wrong code, Expired, Too many tries, Offline, Server error.
- `summary`: Watch, Phone only, First nights, Syncing, Partial, No data, Before night 1.
- `journal`: Entries, No entries yet.
- `orders`: default, Other statuses (payment pending, partly shipped, parcels, no tracking, cancelled), Empty, Hidden Apple email.
- `odetail`: open an order from `orders`. Each status shows its own detail.
- `cart`: default, Sold out, Price changed.
- `thanks`: Paid, Payment confirming.
- `health`: iPhone, Android, No Health Connect. The button opens a stand-in for the system permission sheet.
- `link`: code `999999` = too many tries. Code `333333` = email already linked to another account.

Add `&health=no`, `checking`, `watch`, `phone` or `empty` to the URL to set the Apple Health state. Example: `night.html?at=hdata&health=phone`.

Add `?resume=<onboarding screen>` to see onboarding continue after the app was closed. Example: `night.html?resume=about`.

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
