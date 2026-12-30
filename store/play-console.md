# Filling in Google Play Console

In the order its pages ask. Google's pages were read on 2026-12-30; each number links one. Questionnaire answers live in
[`STORE-LISTING.md`](STORE-LISTING.md), cited here by section. **Private** marks what is typed on the site only:
this repository is public. **Owner** marks what nobody else can do.

## 1. The developer account

- **Owner.** Open the account, pay the fee, and prove who you are. Google shows some of these details on the store page:
  read which before you choose a personal or an organisation account ([13628312](https://support.google.com/googleplay/android-developer/answer/13628312)).
- **Owner, personal account.** Prove you have an Android phone: open the Play Console app, as the account's owner, on a real
  phone with Android 10 or later that is not rooted. Nothing can be published before
  ([14316361](https://support.google.com/googleplay/android-developer/answer/14316361)).
- **Owner, personal account made after 13 November 2023.** Find **12 people with an Android phone** now. They must stay in a
  closed test for 14 days in a row before Google lets the game out (§ 6). It is the longest wait of the whole list.

## 2. Create app

[9859152](https://support.google.com/googleplay/android-developer/answer/9859152)

| Field | Value |
| --- | --- |
| App name | `metadata/en-US/name.txt` |
| Package name | `com.metasito.murlan` |
| Default language | English (United States), en-US |
| App or game | Game |
| Free or paid | Free |
| Contact email | support@murlanroyale.com |
| Declarations | **Owner** reads and accepts them, with Play App Signing |

## 3. App content

*Monitor and improve > Policy and programs > App content* ([9859455](https://support.google.com/googleplay/android-developer/answer/9859455)).

| Declaration | Answer |
| --- | --- |
| Privacy policy | `metadata/en-US/privacy_url.txt` |
| Ads | No |
| Sign-in details | Online play needs an account, the rest does not. See below |
| Content ratings | Email support@murlanroyale.com, category Game, then [`STORE-LISTING.md`](STORE-LISTING.md) §2.3 |
| Target audience | 13-15, 16-17 and 18 and over. Nothing under 13, which brings the Families policy ([9867159](https://support.google.com/googleplay/android-developer/answer/9867159)). Appeals to children by accident: no |
| Data safety | [`STORE-LISTING.md`](STORE-LISTING.md) §4 ([10787469](https://support.google.com/googleplay/android-developer/answer/10787469)) |
| Account deletion address, inside Data safety | <https://murlanroyale.com/delete-account/> ([13327111](https://support.google.com/googleplay/android-developer/answer/13327111)). Open it once first: it is live only after the site is generated and pushed. For a request sent from the account's verified address, the owner resets the password (`scripts/database/reset-password.mjs`), signs in with it and deletes the account in the app; a suspended one is restored on `/admin` first. |
| Advertising ID | No. No library of the app declares `AD_ID`; the uploaded bundle's page lists its permissions, so look once ([6048248](https://support.google.com/googleplay/android-developer/answer/6048248)) |
| Government app | No |
| Financial features | "My app doesn't provide any financial features" ([13849271](https://support.google.com/googleplay/android-developer/answer/13849271)) |
| Health | None. The form is still required ([14738291](https://support.google.com/googleplay/android-developer/answer/14738291)) |
| News app | No |

Age signals of some countries' laws are decided separately; nothing here answers for them.

**Sign-in details** ([15748846](https://support.google.com/googleplay/android-developer/answer/15748846)). In English, working at any
time, from any country, with no code sent by mail.

- Name: `Online play`
- Username and password: **private**. Use the demo account of the App Store review, with its email confirmed.
- Any other instructions:

```
Only online play needs this account. On the home screen tap "Sign in".
Alone? "With friends" opens a room, "Fill with bots" takes the empty seats.
Offline: "Bots" on the home screen, no account.
Delete account: Settings, "Delete account".
Report or block: "..." beside a player in Friends, Ranking or a room, or the menu during an online match.
Chat is 8 fixed pictures and 8 fixed phrases. No betting, purchases or ads.
```

If a reviewer asks for more, `metadata/review_information/notes.txt` has every step; its first paragraph names Apple's devices, so leave that one out.

## 4. Store settings and main store listing

*Grow users > Store presence.* Category: Game, Card. Tags: [`STORE-LISTING.md`](STORE-LISTING.md) §2.1. Contact: support@murlanroyale.com and
<https://murlanroyale.com/>; the phone number is optional and **private**.

| Field | English (en-US) | Italian (it-IT) | Albanian (sq) |
| --- | --- | --- | --- |
| App name, 30 | `metadata/en-US/name.txt` | `metadata/it/name.txt` | `sq/name.txt` |
| Short description, 80 | `play/en-US/` | `play/it-IT/` | `play/sq/` |
| Full description, 4000 | `metadata/en-US/description.txt` | `metadata/it/description.txt` | `sq/description.txt` |
| Icon | `play/icon.png` | the same | the same |
| Feature graphic | `play/en-US/` | `play/it-IT/` | `play/sq/` |
| Phone pictures | `screenshots/en-US/iphone/large-*` | `screenshots/it/iphone/large-*` | `screenshots/sq/iphone/large-*` |
| 7-inch and 10-inch tablet pictures | `screenshots/en-US/ipad/pad-*` | `screenshots/it/ipad/pad-*` | none: Play shows the default language's |
| Text for screen readers, 140 | `play/alt.json`, by picture | the same | the same |

**Which pictures.** The default is the App Store's own, so that both stores show one game. Google accepts them, but recommends games in its large
panels only from three or more 16:9 pictures of 1920 x 1080, and advises against a device drawn round the screen and words over 20% of the picture
([9866151](https://support.google.com/googleplay/android-developer/answer/9866151)). `play/<language>/phone/` and `tablet/` are a ready set of the same six
subjects at that size, with no device. You choose when you upload: take one set or the other, in number order.

**Owner decides:** "The ultimate card game" and its Italian twin open the short description. Google's metadata policy forbids claims of rank such as
"best" ([9898842](https://support.google.com/googleplay/android-developer/answer/9898842)); "ultimate" is not named there, and a reviewer could still object.

## 5. Countries

Set per track. **Owner decides**; suggested: the App Store's list ([§ 4](app-store-connect.md)). Give the closed test every country a tester's Google account is in.

## 6. Testing, then production

[14151465](https://support.google.com/googleplay/android-developer/answer/14151465). `eas submit` needs a Google service account key at `google-service-account.json`,
which git ignores ([Expo's steps](https://expo.fyi/creating-google-service-account)): **owner**.

1. **Build:** `eas build --platform android --profile production`. It uses paid build credit: **owner**.
2. **Internal test:** `eas submit --platform android --profile production`. Up to 100 people you name, within minutes, before §§ 3 and 4 are done. Play one
   offline match and one online match on a real phone. An invitation reaches an Android phone only once the build carries FCM credentials.
3. **Closed test:** finish §§ 3 and 4, then `eas submit --platform android --profile closed`. Add the testers' Google addresses, send them the opt-in link.
   **At least 12 must join and stay joined for 14 days in a row**; one who leaves and comes back starts again. Ask them to play, online too, and to write what they
   think: keep their answers, since the next form asks for them.
4. **Apply for production:** Dashboard, "Apply for production". **Owner** answers how testers were found, what they did and said, what changed, and why the game is
   ready. Google usually answers within seven days.
5. **Production:** promote the tested release, with `play/<language>/release_notes.txt`. Turn on managed publishing first, so that the day is yours
   ([9859654](https://support.google.com/googleplay/android-developer/answer/9859654)).

A free game is also offered on **Google Play Games on PC** unless you turn it off. Turn it off for 1.0.0: nobody has tested it there.
