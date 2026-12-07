# Submitting to the Chrome Web Store

1. Build the ZIP: `npm run models` (if the models are not there yet), then `npm run pack`. The result
   is `dist/tirgum-<version>.zip`.
2. Developer Dashboard → **Add new item** → upload the ZIP.
3. **Store listing**: texts and images from `listing.md`, screenshots from `screenshots/`.
4. **Privacy practices**: answers from `review-answers.md`, the link to `privacy-policy.md`.
5. **Distribution**: visibility Public or Unlisted (link only), all regions.
6. The Google account needs 2-Step Verification, or the item cannot be submitted.
7. **Submit for review**. Review time is not guaranteed; a first submission and broad host access
   take longer.

Every later upload needs a new version in `package.json` and `src/manifest.json` (`npm run pack`
checks that they match).
