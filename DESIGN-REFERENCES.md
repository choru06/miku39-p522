# MIKU / 39 interface references

## Screens reviewed in Aside

The benchmark used manufacturer screenshots and support guides. The compact-window
tradeoffs below are design judgments for Mouse Studio. They do not describe tested
resize behavior in the reference apps.

| Screen | What the screenshot shows | Decision for Mouse Studio |
| --- | --- | --- |
| Logitech G HUB Sensitivity | The profile is at top left, the current DPI is underlined in a value list, and stage markers share a scale beside it. The report rate sits below the list. [Support guide](https://support.logi.com/hc/en-us/articles/360023371613-How-do-I-add-or-remove-mouse-DPI-speeds-in-G-HUB) · [Screenshot](https://cx-assets.logi.com/CC%20Graphics/GHUB/DPISettings_2.jpg) | Label the live stage next to its value and keep polling in the same view. Give stages individual sliders so adjacent low DPI values remain easy to target. |
| Razer Synapse 4 Performance | Stage rows use parallel sliders and numeric values. The polling guide shows the Performance tab among the device tabs and polling as labeled presets. [DPI guide](https://mysupport.razer.com/app/answers/detail/a_id/1712/~/how-to-adjust-the-dpi-setting-on-a-razer-mouse-through-razer-synapse) · [Stage screenshot](https://dl.razerzone.com/src2/13872/13872-5-en-v1.png) · [Polling guide](https://mysupport.razer.com/app/answers/detail/a_id/1980/~/how-to-adjust-the-polling-rate-on-a-razer-mouse) | Put each slider and its exact input in the same row. Omit X/Y and per-stage toggles, which are outside the app's P522 controls. |
| Corsair iCUE DPI | Device Memory Mode is below the name in the device menu. A mouse preview sits above separate preset, DPI-stage, and indicator panels. Memory Mode exposes an explicit device save. [DPI screenshot](https://help.corsair.com/hc/article_attachments/29499253887757) · [Memory Mode guide](https://www.corsair.com/ww/en/explorer/gamer/mice/how-to-set-up-device-memory-mode-dmm-in-icue) | Keep an always-labeled hardware apply action and separate local presets. Put the image alongside the editor so it does not push routine desktop edits down. |
| SteelSeries GG Aerox 3 Illumination | The left columns hold configurations and effects. Device zones occupy the canvas, with preview and save in the bottom bar. [Support guide](https://support.steelseries.com/hc/en-us/articles/6586464589069-RGB-settings-on-your-device-Adjusting-and-Customizing) · [Screenshot](https://support.steelseries.com/hc/article_attachments/43616747114381) | Keep preview and hardware writes distinct. Use a single settings surface to avoid squeezing the editor between configuration columns. |
| Wootility Rapid Trigger | A device map sits above local explanations, a numeric sensitivity reading, and adjustment controls. The image is a workspace crop. [Support guide](https://help.wooting.io/article/102-how-to-set-up-rapid-trigger) · [Screenshot](https://d33v4339jhl8k0.cloudfront.net/docs/assets/64082254512c5e08fd71b09e/images/64e74f3ab0995a5390539740/file-DAbx0WgmQu.png) | Keep the affected setting and its units beside the controls. Keep hardware profile identity out of the local preset list. |

## ASUS art direction

The collaboration page makes the character a large foreground crop with mint and
magenta graphic accents and condensed product typography. The mouse product page
has a distinct chibi illustration and an off-white, mint, and magenta mouse.
Mouse Studio uses the campaign artwork as the default for new installs, retains
the chibi theme, film still, and nine gallery options, and shows official product
angles alongside the background selector. The application uses a continuous
graphite work surface and limits mint to live state, selection, and apply.
[Official collaboration](https://www.asus.com/event/TUFGamingxHatsuneMiku/) ·
[Official mouse page](https://www.asus.com/accessories/mice-and-mouse-pads/tuf-gaming/asus-tuf-gaming-mini-wireless-mouse-hatsune-miku-edition/)

The distribution references ASUS-hosted artwork by URL. Image and character
rights remain with their respective owners. Settings continue to work if the
image CDN is unavailable.

The UI refinement followed [unslop by Damir Sokolovsky](https://heydamir.design/unslop) (CC BY 4.0).
