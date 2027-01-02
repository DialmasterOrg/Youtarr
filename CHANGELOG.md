# Changelog

## [v1.98.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.98.0) - 2027-01-02

### Features

* add AV1 preferred video codec option ([6502f55](https://github.com/DialmasterOrg/Youtarr/commit/6502f55ee752bcc94b576bd7776ecb0a1e10b887))


### Bug Fixes

* clear security audit failures ([513ceba](https://github.com/DialmasterOrg/Youtarr/commit/513cebaf0fae19e71b30f8255942b48114372e62))
* **activity:** respect locale and show job hours ([a18cdd6](https://github.com/DialmasterOrg/Youtarr/commit/a18cdd65d0fec39dd24bf33575583710d3490e92)), closes [#1113](https://github.com/DialmasterOrg/Youtarr/issues/1113)
* **docs:** add missing db:create-migration npm script referenced in DATABASE.md ([6cf1ab0](https://github.com/DialmasterOrg/Youtarr/commit/6cf1ab089efe277b343d478707e1785d44c21ffb))
* **stream:** destroy file stream when response closes ([b30f3ca](https://github.com/DialmasterOrg/Youtarr/commit/b30f3ca453ce4c09999e5ab056233d63847b407a))
* clear security audit failures ([c7734e3](https://github.com/DialmasterOrg/Youtarr/commit/c7734e38ed823f7e56313444b372300c2f09d9e8))
* keep resolution when AV1 is unavailable ([09965d5](https://github.com/DialmasterOrg/Youtarr/commit/09965d5014697770ea8f76418d1ac4f46e15f16c))
* refuse URLs that list playlists instead of videos ([d404961](https://github.com/DialmasterOrg/Youtarr/commit/d404961cf732ee221cf2e234ea60564406e43240))
* report a download group when yt-dlp crashes in it ([944b31c](https://github.com/DialmasterOrg/Youtarr/commit/944b31c217cdb5c39946aee7cb6c3c115b242d34)), closes [#1132](https://github.com/DialmasterOrg/Youtarr/issues/1132)


### Continuous Integration

* bump the github-actions group across 1 directory with 3 updates ([d80470f](https://github.com/DialmasterOrg/Youtarr/commit/d80470f051c41627ce267ccb9344b38188a466f0))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.97.2...v1.98.0

## [v1.97.2](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.97.2) - 2026-11-30

### Bug Fixes

* stop emptied folders blocking downloads ([0fa291a](https://github.com/DialmasterOrg/Youtarr/commit/0fa291a286595b22ab68a6914a6b2651c2565576)), closes [#1100](https://github.com/DialmasterOrg/Youtarr/issues/1100) [#1079](https://github.com/DialmasterOrg/Youtarr/issues/1079)

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.97.1...v1.97.2

## [v1.97.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.97.1) - 2026-11-29

### Continuous Integration

* automate merge-back and reorder release ([a2a707c](https://github.com/DialmasterOrg/Youtarr/commit/a2a707cc6daa81694024ac4a8a3200e0ea50b0d3))
* bump anthropics/claude-code-action ([ac7b69c](https://github.com/DialmasterOrg/Youtarr/commit/ac7b69c9066913ded4d1d4620e74f8f649f2bd8c))


### Documentation

* update CHANGELOG for v1.97.0 [skip ci] ([f8e69af](https://github.com/DialmasterOrg/Youtarr/commit/f8e69af59d9b8b3aff2d690506e850f304684316))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.97.0...v1.97.1

## [v1.97.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.97.0) - 2026-11-29

### Features

* add bulk ignore to the playlist page ([7dba64a](https://github.com/DialmasterOrg/Youtarr/commit/7dba64a8e95208acf933dcd9f1731a28bf9d59aa)), closes [#1077](https://github.com/DialmasterOrg/Youtarr/issues/1077)
* add Homarr and LobsterBoard setup guide ([75e547a](https://github.com/DialmasterOrg/Youtarr/commit/75e547a7db360fd257c15798bed3d89ddcac7b5b)), closes [#1039](https://github.com/DialmasterOrg/Youtarr/issues/1039)


### Bug Fixes

* give confirm dialogs one button convention ([2d2b0df](https://github.com/DialmasterOrg/Youtarr/commit/2d2b0df5476ce2424b4c43816485024d40547650))
* keep thumbnail buttons in place on touch ([e07b842](https://github.com/DialmasterOrg/Youtarr/commit/e07b842afb48fb04c186cc73f80f8370b1a0846e))
* open popovers above when they do not fit ([5d010c7](https://github.com/DialmasterOrg/Youtarr/commit/5d010c7d28680b86e50a921db82f2a82f47b258f))
* resync every page when the connection returns ([624d20c](https://github.com/DialmasterOrg/Youtarr/commit/624d20c33d9db6d6808c07907b61805613913a46))
* say when affected channels are unknown ([bf01930](https://github.com/DialmasterOrg/Youtarr/commit/bf01930ad408ceb8d954a23267eff7b8a40067a3))
* show a plain message when a request fails ([7f03b13](https://github.com/DialmasterOrg/Youtarr/commit/7f03b1367c5766f552a059486af77d2e58677313))
* show sizes under 1MB in kilobytes ([b8b0cb3](https://github.com/DialmasterOrg/Youtarr/commit/b8b0cb39144abba2e13cf3ce63717113d4cec65a))
* show why queueing a download failed ([1c321d8](https://github.com/DialmasterOrg/Youtarr/commit/1c321d8f9a8020131d1ec959d21deba90cf7ae77))
* stop harmless yt-dlp warnings flagging jobs ([08debfd](https://github.com/DialmasterOrg/Youtarr/commit/08debfd353565237b00e5608320e9756cb0ceeac))
* stop infinite scroll skipping or stalling ([7f84e53](https://github.com/DialmasterOrg/Youtarr/commit/7f84e5347abc04caad1c49e61b9fd69676476875))
* stop pausing after deletes outside Youtarr ([356df4f](https://github.com/DialmasterOrg/Youtarr/commit/356df4f269f2e365248b3148f85c0c1facc1623f)), closes [#1079](https://github.com/DialmasterOrg/Youtarr/issues/1079)
* stop re-downloading after channel errors ([8f0a953](https://github.com/DialmasterOrg/Youtarr/commit/8f0a953d7615b51c4a8fe2295274831fede8bf97)), closes [#1081](https://github.com/DialmasterOrg/Youtarr/issues/1081)
* use one info icon that opens on tap ([616aecb](https://github.com/DialmasterOrg/Youtarr/commit/616aecbd09de956219923401fb406d0a9eab5b65))
* use one selection rule for channel video rows ([b9b4345](https://github.com/DialmasterOrg/Youtarr/commit/b9b434509bafbed7ee93097260c1d975506db606))


### Code Refactoring

* build rate limiters with one factory ([303a614](https://github.com/DialmasterOrg/Youtarr/commit/303a614ab3e57117f969c2fad22c41f0949d3575)), closes [#1086](https://github.com/DialmasterOrg/Youtarr/issues/1086)
* decompose ChannelVideos into hooks ([eb7a3cc](https://github.com/DialmasterOrg/Youtarr/commit/eb7a3cc670c44ff76a4a8aedf31122f781d10ea5)), closes [#722](https://github.com/DialmasterOrg/Youtarr/issues/722)
* decompose jobModule into sub-modules ([63f378a](https://github.com/DialmasterOrg/Youtarr/commit/63f378a984ace17a03fa581f0386cc0eb474fc3b)), closes [#723](https://github.com/DialmasterOrg/Youtarr/issues/723)
* list channel settings fields once ([a9c39d7](https://github.com/DialmasterOrg/Youtarr/commit/a9c39d72fe18557fd360659a58f90151ca5aedda))
* merge duplicated client hooks and UI ([7e31db4](https://github.com/DialmasterOrg/Youtarr/commit/7e31db4f9ec67c9b8cbc8d692da26ca69aaabc9d))
* share client request and format helpers ([fe0dc4b](https://github.com/DialmasterOrg/Youtarr/commit/fe0dc4b69d491b7a964f1ca4434dafdd862d0f9a))
* share notification formatting code ([5aa5108](https://github.com/DialmasterOrg/Youtarr/commit/5aa510878e8a68afa2cee8c528d15a26556d5fcd)), closes [#1086](https://github.com/DialmasterOrg/Youtarr/issues/1086)
* share one adapter for emby and jellyfin ([e0ad4d6](https://github.com/DialmasterOrg/Youtarr/commit/e0ad4d6c1dd009ef5193c7582c37bc17538fb758)), closes [#1086](https://github.com/DialmasterOrg/Youtarr/issues/1086)
* share one builder for yt-dlp downloads ([dad5746](https://github.com/DialmasterOrg/Youtarr/commit/dad574628f95add1a16c7454132aebddb6b3231d)), closes [#1086](https://github.com/DialmasterOrg/Youtarr/issues/1086)
* share video row pieces across pages ([76b024a](https://github.com/DialmasterOrg/Youtarr/commit/76b024a328c275efbb9ecd6ba37943c8ac602da7))
* share youtube ids, urls and option lists ([9698a9c](https://github.com/DialmasterOrg/Youtarr/commit/9698a9cb1c8dcfa80ebb126f35ee4313860bbd59)), closes [#1086](https://github.com/DialmasterOrg/Youtarr/issues/1086)


### Documentation

* update CHANGELOG for v1.96.0 [skip ci] ([92328d5](https://github.com/DialmasterOrg/Youtarr/commit/92328d52e64a71a1ade15a9caf73e5d689f80a2b))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.96.0...v1.97.0

## [v1.96.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.96.0) - 2026-11-25

### Features

* add external API administrator UI ([8cc2b8e](https://github.com/DialmasterOrg/Youtarr/commit/8cc2b8e2345b573c297aabb6db0c743bc6dd3f79))
* add external API control plane ([52f5ab4](https://github.com/DialmasterOrg/Youtarr/commit/52f5ab4d6d080c6ee8dd9253bb3cceeb845f76f9))
* add external API control plane ([699a621](https://github.com/DialmasterOrg/Youtarr/commit/699a6212722e00a9e8e05dabeedb65a259becd11))
* add external API persistence foundation ([bf14e3f](https://github.com/DialmasterOrg/Youtarr/commit/bf14e3f96c151f10c1c7cbc9bacb1011177fa5b3))
* add playlist download filters ([bcf819c](https://github.com/DialmasterOrg/Youtarr/commit/bcf819c9852d9b38be30c6aa5b7a9d33f004adc0)), closes [#1060](https://github.com/DialmasterOrg/Youtarr/issues/1060)
* default external API capability off ([c11f1b8](https://github.com/DialmasterOrg/Youtarr/commit/c11f1b8213ee5fc6f94f5540c35daa5286950434))
* expose external API runtime capability ([927396a](https://github.com/DialmasterOrg/Youtarr/commit/927396a92f78128f81f65a21aa0ad3edb0db39da))
* follow background request execution in the Requests queue ([0f9d9ec](https://github.com/DialmasterOrg/Youtarr/commit/0f9d9ec9311772c1a0d909895d047189c85ae592))
* gate external requests by runtime capability ([fb4c93f](https://github.com/DialmasterOrg/Youtarr/commit/fb4c93f73268f77487bada57d463fbd94a4c1951))
* hand subtitles to Sonarr and Radarr ([45132a5](https://github.com/DialmasterOrg/Youtarr/commit/45132a51ba7b096ae2cc56d6d6437559b31dade5)), closes [#1065](https://github.com/DialmasterOrg/Youtarr/issues/1065)
* hide external key controls when API is disabled ([c0b3fbe](https://github.com/DialmasterOrg/Youtarr/commit/c0b3fbe878c3166a3da8736cba7a7e1914825f3c))
* notify when YouTube cookies stop working ([b9579c8](https://github.com/DialmasterOrg/Youtarr/commit/b9579c8796d48c42b9c70be737b3ee97d33b8cdc)), closes [#1066](https://github.com/DialmasterOrg/Youtarr/issues/1066)
* pass external API capability to key settings ([e3652d2](https://github.com/DialmasterOrg/Youtarr/commit/e3652d238b8dfce1eb48c378bdd0034eba92b9ba))
* prepare external API persistence foundation ([5889df2](https://github.com/DialmasterOrg/Youtarr/commit/5889df2e301604e8f68b0219274657b38a820b4a))
* type external API runtime capability ([1d5cab5](https://github.com/DialmasterOrg/Youtarr/commit/1d5cab5e6886a60240f05398b2b5a10b56d78ac9))
* write separate mp3 .m3u for video + mp3 ([4abc4da](https://github.com/DialmasterOrg/Youtarr/commit/4abc4da7dba8a39732362c6d32222e27abc1680f)), closes [#925](https://github.com/DialmasterOrg/Youtarr/issues/925)


### Bug Fixes

* accept only named YouTube hosts in lookups ([4602f0a](https://github.com/DialmasterOrg/Youtarr/commit/4602f0a4fa6053b90692bed00bb2a7e522004f5c)), closes [#1076](https://github.com/DialmasterOrg/Youtarr/issues/1076)
* align external API capability gate ([52b0844](https://github.com/DialmasterOrg/Youtarr/commit/52b0844e311eec65ade98d05c899d7c15fd3723e))
* break channel list sort ties by id ([bfcef58](https://github.com/DialmasterOrg/Youtarr/commit/bfcef580e5b15fcd1baab71b13198fe7fb0c697b))
* cap channel thumbnails at 512 px ([66489f9](https://github.com/DialmasterOrg/Youtarr/commit/66489f9ec238e9306c08ad069ec29938081b2d32))
* check the channel URL yt-dlp reports before saving it ([e85e6ed](https://github.com/DialmasterOrg/Youtarr/commit/e85e6ed0e3022bcad32be4033b46691e0886f8c1))
* clear dependency audit findings ([3da0a68](https://github.com/DialmasterOrg/Youtarr/commit/3da0a682d6d45c47bd49e59764dc0b95569e8680))
* close config watcher after fixture validation ([0b43baa](https://github.com/DialmasterOrg/Youtarr/commit/0b43baab96897946a2e6c2398a6371a97a40881b))
* close config watcher after fixture validation ([11e6149](https://github.com/DialmasterOrg/Youtarr/commit/11e614933a93a89916c2372a96da30958135e7e8))
* close dialogs on a backdrop click again ([b4bc43b](https://github.com/DialmasterOrg/Youtarr/commit/b4bc43ba22992816d46b7ef5ffd97981d056eb69))
* close external API compatibility migration markers ([67c4c9a](https://github.com/DialmasterOrg/Youtarr/commit/67c4c9a3b63647af98b5bdc57259115f6be98325))
* cover external cookie files in block advice ([cc3446a](https://github.com/DialmasterOrg/Youtarr/commit/cc3446ab7e12fa23bffed20be9109cf2f53b47fa)), closes [#1070](https://github.com/DialmasterOrg/Youtarr/issues/1070)
* explain YouTube bot checks to the user ([6623417](https://github.com/DialmasterOrg/Youtarr/commit/66234172664a0b04967735595d8a285ce6920cfb))
* find Sonarr episodes with plain titles ([d7c8238](https://github.com/DialmasterOrg/Youtarr/commit/d7c8238c18f874a4b8652b67bfa332cdde8d9bee))
* include channel database ids in list responses ([5840ec6](https://github.com/DialmasterOrg/Youtarr/commit/5840ec677c1414b50c4b552029405530f7ac9d7e))
* isolate external API key dialogs and preserve grants ([4d811e3](https://github.com/DialmasterOrg/Youtarr/commit/4d811e3c95086bf800b139a32a0b99fe71ffe715))
* keep API key policy edits retryable ([2dff745](https://github.com/DialmasterOrg/Youtarr/commit/2dff7453ba1ca85cbc8937b248e3ea69eea427a8))
* keep contract pagination tests watcher-free ([074f14c](https://github.com/DialmasterOrg/Youtarr/commit/074f14c9bb1b35cea0dfefd0c6d319c618bf7495))
* keep contract pagination tests watcher-free ([45b7dd4](https://github.com/DialmasterOrg/Youtarr/commit/45b7dd4604f41aa40bc10711bfde4555dac33fdb))
* keep external request actions visible on mobile ([ac89554](https://github.com/DialmasterOrg/Youtarr/commit/ac89554b0fae482c2fd3ea64cafc189cb5df2ce6))
* keep external request tests watcher-free ([f186253](https://github.com/DialmasterOrg/Youtarr/commit/f186253ab8ec164a1d806a935927139c43ad2c23))
* keep external request tests watcher-free ([ebc698b](https://github.com/DialmasterOrg/Youtarr/commit/ebc698b05feef393212c0a6ad0d708e1f74010d6))
* keep grants on disabled channels when saving a key ([55edba8](https://github.com/DialmasterOrg/Youtarr/commit/55edba8204f3b25e399d67989782c1ca738243cd))
* keep select content in its portal ([78a9a81](https://github.com/DialmasterOrg/Youtarr/commit/78a9a81ed7327f623f667d42b93c08c80138a6c0))
* limit the select change to the trusted-event guard ([9ee25db](https://github.com/DialmasterOrg/Youtarr/commit/9ee25db7a1b8f5e760cb7ec3ea1fc6d85629aeef))
* make external API opt-in and verify MariaDB migrations ([23a3680](https://github.com/DialmasterOrg/Youtarr/commit/23a36804df7db8ac8e137504596bd59ce969d201))
* make external API opt-in and verify MariaDB migrations ([bddf26a](https://github.com/DialmasterOrg/Youtarr/commit/bddf26a4f5b036b6d20a2ba1aa862cbfdd78d2de))
* make external request review retries reliable ([f49effb](https://github.com/DialmasterOrg/Youtarr/commit/f49effb90bc7ff02fcfc0c957c4a46c5bcaae62b))
* make Select all act on the channels shown ([207635b](https://github.com/DialmasterOrg/Youtarr/commit/207635b199b2e90f7a90f7bdb1d694a6b1b894ab))
* normalize gated key section formatting ([8157650](https://github.com/DialmasterOrg/Youtarr/commit/8157650206b055a62dacb2d4a6d7e01ff07d64a7))
* only fetch YouTube URLs when adding channels and playlists ([4354252](https://github.com/DialmasterOrg/Youtarr/commit/4354252c4df7f201c63c2f7b970f36114cefc5a5))
* only treat the polled query as a silent reload ([806ea2c](https://github.com/DialmasterOrg/Youtarr/commit/806ea2c891749d5e7110e25ad7a5f7cb9d8841b8))
* pass ffmpeg resize arguments as a list ([8a98729](https://github.com/DialmasterOrg/Youtarr/commit/8a98729058c17d6dab55f7f36f81a8102cd894c9))
* pass the parsed YouTube URL on to yt-dlp ([13d0cab](https://github.com/DialmasterOrg/Youtarr/commit/13d0cab71bcb77b62dd469805f5534f558840746))
* polish the channel picker and key editor ([551ac51](https://github.com/DialmasterOrg/Youtarr/commit/551ac51cf74e156f3970fbd46eafe1f81a6f606e))
* preserve API key section test defaults ([74e8837](https://github.com/DialmasterOrg/Youtarr/commit/74e883752371d9bd62fd3e8e88e1f91fcbb84e54))
* reconcile runtime dependency lockfile ([9d9cec4](https://github.com/DialmasterOrg/Youtarr/commit/9d9cec4f7193bf012b793e1f1ced5c35c01ff871))
* reissue external API migrations after schema normalization ([8731466](https://github.com/DialmasterOrg/Youtarr/commit/873146657b0843d183f9fc0d983bc0c05c4d9e5d))
* restore external API foundation CI ([fb1cf01](https://github.com/DialmasterOrg/Youtarr/commit/fb1cf01ddb83ef8c5afb7e2b6ff661ba84159e72))
* return to the list after deciding a request from it ([1416e92](https://github.com/DialmasterOrg/Youtarr/commit/1416e921861b7fd1c10afd701b0831bed847c8ab))
* save the same channel URL form from both refresh paths ([a26a140](https://github.com/DialmasterOrg/Youtarr/commit/a26a1405fd44685719bce05468233955f261d357))
* tidy the API key lists and add read-only status keys ([30583cd](https://github.com/DialmasterOrg/Youtarr/commit/30583cd79a5f9d4842205892d927b4cc5a38a7e0))
* tolerate a dormant grant when saving channel grants ([161bdcc](https://github.com/DialmasterOrg/Youtarr/commit/161bdccfba91d725fdabc0569716d19e29220687))
* use portable JSON literal in API key migration ([d10af4a](https://github.com/DialmasterOrg/Youtarr/commit/d10af4aa67208c38b0344ff55f0322983f2d93c1))
* wait for the config before redirecting away from Requests ([834964a](https://github.com/DialmasterOrg/Youtarr/commit/834964af15610054b42928e73e3aec5e88381457))


### Continuous Integration

* bump anthropics/claude-code-action ([8e98dbb](https://github.com/DialmasterOrg/Youtarr/commit/8e98dbb61d55ac22f80fd8ba14483bb20727ace0))


### Styles

* clean extracted API key helpers ([97bcf3b](https://github.com/DialmasterOrg/Youtarr/commit/97bcf3b00c859a6b893a21d0158a6ed7eb8700ba))


### Code Refactoring

* add API key helper component ([8961bd6](https://github.com/DialmasterOrg/Youtarr/commit/8961bd6aa15042f2eaae7b55d3db5abdf49db94e))
* add API key helper component ([6be3136](https://github.com/DialmasterOrg/Youtarr/commit/6be31367e2b887915bac9e9a25059faa389abbeb))
* add API key helper component ([f60b574](https://github.com/DialmasterOrg/Youtarr/commit/f60b57402ef32d61b663adc6b8618c007013db20))
* export channel list response type ([2b3a2ed](https://github.com/DialmasterOrg/Youtarr/commit/2b3a2ed93a9713231ba8204d982faabc7fe842f8))
* extract api key channel grant helpers ([b5f7b3e](https://github.com/DialmasterOrg/Youtarr/commit/b5f7b3eb814f191d56dd8af7274fb813434c2538))
* import new icons from lib/icons ([e6609e2](https://github.com/DialmasterOrg/Youtarr/commit/e6609e26c8f7045d87ac7534f828d88bf73295a7))
* import the Requests nav icon from lib/icons ([b50ed54](https://github.com/DialmasterOrg/Youtarr/commit/b50ed545661132ba8fbc48963cffc9631dd9ac6a))
* name the external key workload limits once ([927640a](https://github.com/DialmasterOrg/Youtarr/commit/927640a58c5887be67306cd6089c489435f2961d))
* read subtitle open flags when used ([753b8f0](https://github.com/DialmasterOrg/Youtarr/commit/753b8f00a48d5b8589622b064d95b96f0be6d85d)), closes [#1065](https://github.com/DialmasterOrg/Youtarr/issues/1065)
* tidy the external request queue components ([144251b](https://github.com/DialmasterOrg/Youtarr/commit/144251b456d24fb612e7749cb017d405cf93efe7))
* trim the API keys section's dialog state ([879ba0e](https://github.com/DialmasterOrg/Youtarr/commit/879ba0eb4124e3b677f8e11ec0bb073855834f1e))


### Documentation

* describe external API config capability ([74f5c04](https://github.com/DialmasterOrg/Youtarr/commit/74f5c04c30bdfb81826611e31acd381b541b5366))
* describe ExternalRequests architecture ([6693dfe](https://github.com/DialmasterOrg/Youtarr/commit/6693dfe472cec8aa6cd120b0706743e9ec6c0c48))
* describe the API keys page and Requests queue as built ([1231cca](https://github.com/DialmasterOrg/Youtarr/commit/1231cca2c6770623386d6bc66af10295092832b8))
* describe the API keys page as it works with the External API ([74e84cf](https://github.com/DialmasterOrg/Youtarr/commit/74e84cf875f1514d18ea00cc4d208c94d4990da9))
* document external API request navigation ([8e953c6](https://github.com/DialmasterOrg/Youtarr/commit/8e953c6f9d310b2486a09d9d73e230e409dab2d4))
* refresh README and comparison doc ([6ab0a31](https://github.com/DialmasterOrg/Youtarr/commit/6ab0a3146d3c5fb0abf2fb8eace6d40ec9b841dc))
* update CHANGELOG for v1.95.0 [skip ci] ([d973881](https://github.com/DialmasterOrg/Youtarr/commit/d973881d53f29a708fd367bdce96c3044af0d2d9))


### Tests

* align logger expectations with current dev ([b27a25e](https://github.com/DialmasterOrg/Youtarr/commit/b27a25e33cbf3b6128361f24f08ccca8adcd4259))
* align PR validation with current dev ([fa22465](https://github.com/DialmasterOrg/Youtarr/commit/fa2246546a829b0b1a3dff0a5ab219955fcc663f))
* close external API review gaps ([df8ba11](https://github.com/DialmasterOrg/Youtarr/commit/df8ba1165196937faf8e1c0d5e9274b10f27e9f3))
* cover disabled direct Requests route ([c425e7e](https://github.com/DialmasterOrg/Youtarr/commit/c425e7e2ae50b52dee28d5347e6c3a83f1c480ba))
* cover enabled Requests navigation ([f15e49a](https://github.com/DialmasterOrg/Youtarr/commit/f15e49a010ffc9d579bc57785690b64f1f827fd6))
* cover external API runtime capability ([87971a7](https://github.com/DialmasterOrg/Youtarr/commit/87971a7daafe95f5b65e9c5d1d5cd4d98ec0aaf3))
* cover external request review states ([3d689ca](https://github.com/DialmasterOrg/Youtarr/commit/3d689ca97f714ccc1f5cb9080dca277c84d7dd69))
* cover the API key hook calls, policy checks and access editor ([4c221e8](https://github.com/DialmasterOrg/Youtarr/commit/4c221e8f92d4a57e56e24c7fdb3188065734a409))
* drop the select-in-dialog test that cannot reach the touch guard ([c836856](https://github.com/DialmasterOrg/Youtarr/commit/c83685664f102dbac6a70cd8631ddb5c279a9d3b))
* keep auto-removal route mocks isolated ([c36ce89](https://github.com/DialmasterOrg/Youtarr/commit/c36ce89e3d014a45670a913827718917c37da4f6))
* keep auto-removal route mocks isolated ([90c578c](https://github.com/DialmasterOrg/Youtarr/commit/90c578cbdd6b446df48c59f509f333bac556f2db))
* keep channel model mocks association-compatible ([122fd47](https://github.com/DialmasterOrg/Youtarr/commit/122fd47e716e7d40b70d69bcc76cec96e813d79d))
* point capability check at the moved external API config module ([ab709a9](https://github.com/DialmasterOrg/Youtarr/commit/ab709a9c0246401bbbddfffe83438c28841979f8))
* preserve trusted select pointer guard ([feac0a0](https://github.com/DialmasterOrg/Youtarr/commit/feac0a06c6a1666eb15fe172cf34cb37e28530cb))
* preserve trusted select pointer guard ([26fe94c](https://github.com/DialmasterOrg/Youtarr/commit/26fe94cd6293a754ee2d4cd952b3ad191314eb1d))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.95.0...v1.96.0

## [v1.95.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.95.0) - 2026-11-22

### Features

* add header trim layer ([01c1780](https://github.com/DialmasterOrg/Youtarr/commit/01c17803dc7c495c8fb81246eff8eba6ca09ca87))
* guard library against wrong mounts ([5a97254](https://github.com/DialmasterOrg/Youtarr/commit/5a97254fb9b9d7f757412459fdbebe65c3aa8423)), closes [#1054](https://github.com/DialmasterOrg/Youtarr/issues/1054)


### Continuous Integration

* speed up release image builds ([3c92594](https://github.com/DialmasterOrg/Youtarr/commit/3c9259417c708218946bf2517cb6209bbafa40ad))


### Documentation

* update CHANGELOG for v1.94.0 [skip ci] ([8bb72bb](https://github.com/DialmasterOrg/Youtarr/commit/8bb72bbef54ba8c553f3c8697d35730feec3fda2))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.94.0...v1.95.0

## [v1.94.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.94.0) - 2026-11-20

### Features

* add read-only status API for dashboards ([8ab4578](https://github.com/DialmasterOrg/Youtarr/commit/8ab4578733e6b2bd48ba1964141f35a0faf1807c)), closes [#1039](https://github.com/DialmasterOrg/Youtarr/issues/1039)
* add Sonarr/Radarr Activity tab with history ([7dbbd06](https://github.com/DialmasterOrg/Youtarr/commit/7dbbd06206f6a4bef7321f2660c8e901521be847)), closes [#760](https://github.com/DialmasterOrg/Youtarr/issues/760)
* group settings index, rework core page ([fb18e90](https://github.com/DialmasterOrg/Youtarr/commit/fb18e90e2a399fe03fe1e9237797068a773ad383)), closes [#1044](https://github.com/DialmasterOrg/Youtarr/issues/1044) [#175](https://github.com/DialmasterOrg/Youtarr/issues/175)
* group the settings nav menu ([84a4962](https://github.com/DialmasterOrg/Youtarr/commit/84a4962f463389cc828e9b856e322f7e7162a88d)), closes [#1044](https://github.com/DialmasterOrg/Youtarr/issues/1044) [#175](https://github.com/DialmasterOrg/Youtarr/issues/175)
* protect manual downloads from auto-removal ([8863f1c](https://github.com/DialmasterOrg/Youtarr/commit/8863f1cadcf41a7f96c6e429c2ce753fe3087dc0)), closes [#773](https://github.com/DialmasterOrg/Youtarr/issues/773)
* refresh Jellyfin and Emby after downloads ([3b53517](https://github.com/DialmasterOrg/Youtarr/commit/3b53517e67fbde799e27f4264fe5ea15319128b4)), closes [#948](https://github.com/DialmasterOrg/Youtarr/issues/948)
* retry Sonarr/Radarr grabs YouTube blocked ([daadc29](https://github.com/DialmasterOrg/Youtarr/commit/daadc29fc55c7a1357c3e861e8cfcfa1707e6804)), closes [#1048](https://github.com/DialmasterOrg/Youtarr/issues/1048)


### Bug Fixes

* improve UX for download settings dialog ([b4ee209](https://github.com/DialmasterOrg/Youtarr/commit/b4ee209f2578e963c34cc0928f4f3083d139c652)), closes [#773](https://github.com/DialmasterOrg/Youtarr/issues/773)
* keep menus and popovers on screen in cards ([2ceef5b](https://github.com/DialmasterOrg/Youtarr/commit/2ceef5b0abf7cebb447854dfc463b6eb68ebd0d4))
* remove empty video folder after delete ([0d88d22](https://github.com/DialmasterOrg/Youtarr/commit/0d88d22685edd7b324a3bcd28308ad19f1e0209a)), closes [#941](https://github.com/DialmasterOrg/Youtarr/issues/941)
* send cookies on playlist fetches ([de5e30b](https://github.com/DialmasterOrg/Youtarr/commit/de5e30bbb0761db9c5a68c463e1571ee2c58b08a)), closes [#984](https://github.com/DialmasterOrg/Youtarr/issues/984)
* show playlist sync result on playlist page ([b5a7408](https://github.com/DialmasterOrg/Youtarr/commit/b5a74080c036fa9fae9734530b96216118aac9d5)), closes [#994](https://github.com/DialmasterOrg/Youtarr/issues/994)


### Tests

* mock playlist module in server harnesses ([a300caf](https://github.com/DialmasterOrg/Youtarr/commit/a300caf24fc325c1bac8d17bbefeca652d82b2a5)), closes [#984](https://github.com/DialmasterOrg/Youtarr/issues/984)


### Documentation

* update CHANGELOG for v1.93.0 [skip ci] ([8411512](https://github.com/DialmasterOrg/Youtarr/commit/8411512b15ad46f69fccd22b900e3dcc8617a622))


### Continuous Integration

* bump anthropics/claude-code-action ([52c95ac](https://github.com/DialmasterOrg/Youtarr/commit/52c95ac0c51f715ce96dbe5fa959efa2dae82401))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.93.0...v1.94.0

## [v1.93.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.93.0) - 2026-11-17

### Features

* add Sonarr/Radarr bridge backend ([f589472](https://github.com/DialmasterOrg/Youtarr/commit/f589472b0fc5b684a456d2ed98b998f83f157307)), closes [#760](https://github.com/DialmasterOrg/Youtarr/issues/760)
* add Sonarr/Radarr bridge settings page ([4c96d1d](https://github.com/DialmasterOrg/Youtarr/commit/4c96d1dbcfb0bde76e4b9ab82db5b13deb1878d1)), closes [#760](https://github.com/DialmasterOrg/Youtarr/issues/760)
* guide Sonarr/Radarr setup, add resolution ([d81833c](https://github.com/DialmasterOrg/Youtarr/commit/d81833cb91370306a685feb1c2afad153e407c9b)), closes [#760](https://github.com/DialmasterOrg/Youtarr/issues/760)
* hide Sonarr/Radarr grabs in history ([4d29191](https://github.com/DialmasterOrg/Youtarr/commit/4d29191dec5c64ade2c3e4441703e020f24f4408)), closes [#760](https://github.com/DialmasterOrg/Youtarr/issues/760)
* honest release labels for Sonarr/Radarr ([6730ee3](https://github.com/DialmasterOrg/Youtarr/commit/6730ee30ed4470f61513b0a8555934afefec669c)), closes [#760](https://github.com/DialmasterOrg/Youtarr/issues/760)
* list recent Sonarr/Radarr searches ([2e7e600](https://github.com/DialmasterOrg/Youtarr/commit/2e7e600311e96f810afb8fba45eeb6d7b2530f75)), closes [#760](https://github.com/DialmasterOrg/Youtarr/issues/760)
* match Sonarr searches by episode title ([520ebab](https://github.com/DialmasterOrg/Youtarr/commit/520ebabf9dd4b85ca2ca45357d3b89c8f95bdb1d)), closes [#39](https://github.com/DialmasterOrg/Youtarr/issues/39) [#760](https://github.com/DialmasterOrg/Youtarr/issues/760)
* remove grabbed videos after import ([c324f93](https://github.com/DialmasterOrg/Youtarr/commit/c324f93faf71bfcf5fc4ebb0f9d0895eba737b58)), closes [#760](https://github.com/DialmasterOrg/Youtarr/issues/760)
* support Sonarr/Radarr outside Docker ([43ea038](https://github.com/DialmasterOrg/Youtarr/commit/43ea038b8467440671467257d692fc4eadf2a78c)), closes [#760](https://github.com/DialmasterOrg/Youtarr/issues/760)


### Documentation

* update CHANGELOG for v1.92.0 [skip ci] ([95dba27](https://github.com/DialmasterOrg/Youtarr/commit/95dba271bb0f95567d0a96122815cb6f4b3819c2))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.92.0...v1.93.0

## [v1.92.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.92.0) - 2026-11-14

### Features

* add about page and one-time support prompt ([84ce7d1](https://github.com/DialmasterOrg/Youtarr/commit/84ce7d1bce2c91ccb867a8213b847fc5bdba4354))
* add new language options for Vietnamese, Turkish, Thai, and Indonesian subtitles ([6465a02](https://github.com/DialmasterOrg/Youtarr/commit/6465a024c6ef2134ea0591e6128cda4bdd6c9e4e))
* add Polish to subtitle language options ([21f3449](https://github.com/DialmasterOrg/Youtarr/commit/21f3449843df42ef8db1e0afe20c820be6a417f0))
* check members-only feeds for new videos ([bf0491e](https://github.com/DialmasterOrg/Youtarr/commit/bf0491e1be3e7c185b14a53e756a6d6f030f52fc)), closes [#1019](https://github.com/DialmasterOrg/Youtarr/issues/1019)
* download members-only videos when cookies have access ([eaeb35b](https://github.com/DialmasterOrg/Youtarr/commit/eaeb35b1bc9ea60afad010d91d6a7f7a36f3f6e7)), closes [#857](https://github.com/DialmasterOrg/Youtarr/issues/857)
* open channel pages without waiting ([4bd44bb](https://github.com/DialmasterOrg/Youtarr/commit/4bd44bb72a0586dad6e09baaf415b3482e178097)), closes [#1019](https://github.com/DialmasterOrg/Youtarr/issues/1019)
* search channels from the add field ([fea2875](https://github.com/DialmasterOrg/Youtarr/commit/fea2875a39505e5c6066aa8a1478e524da22bf12)), closes [#933](https://github.com/DialmasterOrg/Youtarr/issues/933)
* use cookies when listing members-only playlists ([1fa7848](https://github.com/DialmasterOrg/Youtarr/commit/1fa7848eea74cb04344f70c11595e6a0236f7728))


### Bug Fixes

* **progress:** show download progress for webm video streams ([0258959](https://github.com/DialmasterOrg/Youtarr/commit/0258959e6307365b5ab7744fb2a6349354445a40))
* address review on members-only access ([02ff63b](https://github.com/DialmasterOrg/Youtarr/commit/02ff63bfa5ea8ac235c06151629164c803201883))
* bot-check advice and titles for failed videos ([c59e0e0](https://github.com/DialmasterOrg/Youtarr/commit/c59e0e0bcf2d2fd80da3f05842d643651d97b788))
* keep members-only filter without live login cookies ([7a1763a](https://github.com/DialmasterOrg/Youtarr/commit/7a1763ad4db16278c1c9309373c07e03dc8e92a3))
* only use announced formats to classify webm streams ([fc85d3e](https://github.com/DialmasterOrg/Youtarr/commit/fc85d3e6b3e259e7395a56cfbaa47d265bf48cd6))
* parse video id after an unclosed bracket ([07514f4](https://github.com/DialmasterOrg/Youtarr/commit/07514f4cbfbf57c8927ccd01583f4150ed664490)), closes [#1021](https://github.com/DialmasterOrg/Youtarr/issues/1021)
* remember rejected cookies for members-only downloads ([b5f96a0](https://github.com/DialmasterOrg/Youtarr/commit/b5f96a0b2621e04ceb323deca12f8cb046b40c6f))
* stop channel list blocking other requests ([93992b2](https://github.com/DialmasterOrg/Youtarr/commit/93992b278338c21d2b9e9101a2f8686f1a81aa31))
* stop Sequelize warnings on channel listings ([5ab99c6](https://github.com/DialmasterOrg/Youtarr/commit/5ab99c6db8608ec3efec31e7d428bfe64a052429))
* stop treating feed outages as a problem ([2c08906](https://github.com/DialmasterOrg/Youtarr/commit/2c0890656cb75042d25e8f8a6c8731e671c031de)), closes [#1019](https://github.com/DialmasterOrg/Youtarr/issues/1019)


### Continuous Integration

* bump the github-actions group across 1 directory with 3 updates ([eb946c8](https://github.com/DialmasterOrg/Youtarr/commit/eb946c859a22d160849a267e7c484ca68ac4a803))


### Documentation

* add Gluetun integration ([3dd223f](https://github.com/DialmasterOrg/Youtarr/commit/3dd223fe9d56033793ed4a541f6f46da5670e79f))
* clarify Gluetun setup and its gotchas ([4597eef](https://github.com/DialmasterOrg/Youtarr/commit/4597eef3b8da4ecbb2e8b2e31f2c5e7ea41d86b8)), closes [#1010](https://github.com/DialmasterOrg/Youtarr/issues/1010)
* clarify instructions regarding Nfo file handling in CoreSettingsSection ([c3e9f0c](https://github.com/DialmasterOrg/Youtarr/commit/c3e9f0c1abbf9ff732a7bf546a5419c9e0fee40a))
* enhance Gluetun integration documentation and add environment variables reference ([e69e1f7](https://github.com/DialmasterOrg/Youtarr/commit/e69e1f72e6c50e4d66d22622c6724b99fd68a9db))
* Revise development prerequisites in DEVELOPMENT.md ([c80824b](https://github.com/DialmasterOrg/Youtarr/commit/c80824b7b00aac398b6e00835320f2f8bd7188e6))
* update CHANGELOG for v1.91.0 [skip ci] ([e3282b4](https://github.com/DialmasterOrg/Youtarr/commit/e3282b493367965a53a4394b640fa53177183290))
* Update development prerequisites in CONTRIBUTING.md and DEVELOPMENT.md ([1f9ac4f](https://github.com/DialmasterOrg/Youtarr/commit/1f9ac4fdc350eb8ca4b9cbbfb34c87e670ed5e0b))
* update Gluetun integration documentation and configuration ([2049aa0](https://github.com/DialmasterOrg/Youtarr/commit/2049aa07c0a838df927532f1e43ed12ac33cbfdd))
* update Gluetun integration documentation and environment variables reference ([42854a8](https://github.com/DialmasterOrg/Youtarr/commit/42854a85acbbd39430875e5581d4ca3f39eee4f9))
* update Gluetun integration note with direct link to configuration file ([5734a89](https://github.com/DialmasterOrg/Youtarr/commit/5734a89d73d99684e9fd6b2a28de48b604f17576))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.91.0...v1.92.0

## [v1.91.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.91.0) - 2026-11-06

### Features

* add a link template for videos in notifications ([74ad603](https://github.com/DialmasterOrg/Youtarr/commit/74ad603148e000f44420f6da0b5b0552a9c30a45)), closes [#961](https://github.com/DialmasterOrg/Youtarr/issues/961)
* add external API control plane ([8c67673](https://github.com/DialmasterOrg/Youtarr/commit/8c676738a44b43bc7f4afb7448789ccfc9f376a5))
* Add new frequency options to FREQUENCY_MAPPING ([813a1ca](https://github.com/DialmasterOrg/Youtarr/commit/813a1ca6929b31f12aeaaa720af94d82f02bb39e))
* add output dir health check timeout env var ([3331783](https://github.com/DialmasterOrg/Youtarr/commit/3331783deb80bb9418b71cfbfd53c3fd6373b570)), closes [#988](https://github.com/DialmasterOrg/Youtarr/issues/988)
* add RSS feed of downloaded videos ([ac92b0a](https://github.com/DialmasterOrg/Youtarr/commit/ac92b0a132524ea22255c73ddc0c20538e43f799)), closes [#533](https://github.com/DialmasterOrg/Youtarr/issues/533) [#998](https://github.com/DialmasterOrg/Youtarr/issues/998) [#533](https://github.com/DialmasterOrg/Youtarr/issues/533)
* open a video from the videos page URL ([0b67971](https://github.com/DialmasterOrg/Youtarr/commit/0b6797184015fd3aa65095740224109908d81e76)), closes [#961](https://github.com/DialmasterOrg/Youtarr/issues/961)
* run external requests in a background executor ([e2f8fac](https://github.com/DialmasterOrg/Youtarr/commit/e2f8fac1fea5a7ae2889025d2480f7cc783f6d33))


### Bug Fixes

* allow external request review with auth disabled and reject non-UTF-8 bodies ([e98ff1d](https://github.com/DialmasterOrg/Youtarr/commit/e98ff1d492ed158051157853927bdd3f5a97c66e))
* bound channel metadata work without limiting catalog refreshes ([c3de9c3](https://github.com/DialmasterOrg/Youtarr/commit/c3de9c366d8805492e3069cf9b479f1016364563))
* close config watcher after fixture validation ([89a8564](https://github.com/DialmasterOrg/Youtarr/commit/89a85643bc742873a705bb784aa74a7b6846a39c))
* harden external API inputs and expose effective availability ([5595104](https://github.com/DialmasterOrg/Youtarr/commit/5595104c011d2e8484321be253961397339059aa))
* keep contract pagination tests watcher-free ([f5e8340](https://github.com/DialmasterOrg/Youtarr/commit/f5e83409086dfc66a9da9291126d9a0daa2dd5c8))
* keep external API changes out of shared logging and ratings ([c0242cc](https://github.com/DialmasterOrg/Youtarr/commit/c0242cce60a41efdfaeda2ba0a53d810789ccfad))
* keep external catalog reads cached-only and portable ([9b87150](https://github.com/DialmasterOrg/Youtarr/commit/9b87150af1735fe07bd40ab5770a231bfd45f314))
* keep external request tests watcher-free ([36f5f5d](https://github.com/DialmasterOrg/Youtarr/commit/36f5f5df6a73109e8d8b65c896c943f56814adcc))
* load external request dependencies lazily at startup ([540260a](https://github.com/DialmasterOrg/Youtarr/commit/540260a208bd167c5977bd842c157f61e85a6713))
* make external API opt-in and verify MariaDB migrations ([0082558](https://github.com/DialmasterOrg/Youtarr/commit/0082558098809aa581fbed4c6ae1a0f0a8377eeb))
* make job summary report what changed ([d0c5676](https://github.com/DialmasterOrg/Youtarr/commit/d0c5676acc685375e221bcdbe9ffb2a936a634e2)), closes [#987](https://github.com/DialmasterOrg/Youtarr/issues/987)
* match external API paths case-insensitively at the app level ([8e5bcc9](https://github.com/DialmasterOrg/Youtarr/commit/8e5bcc9fbd02df4a6a99693f14b6530e59433bef))
* patch proxy address trust validation for external ingress ([e35e430](https://github.com/DialmasterOrg/Youtarr/commit/e35e430b47a1ee274451be3dfcdefa8b99285539))
* point the external fixture check at the moved test ([60e5a65](https://github.com/DialmasterOrg/Youtarr/commit/60e5a654f9c30dff3d9e73021a404e1f3640873c))
* preserve external request retries and completed results ([1882438](https://github.com/DialmasterOrg/Youtarr/commit/188243877acfedecf42ec680c7c8e33f63ffcd99))
* raise filename preview timeout to 20 seconds ([5757b6b](https://github.com/DialmasterOrg/Youtarr/commit/5757b6ba7548699d08fb090bd13e9c730fd59d9d)), closes [#981](https://github.com/DialmasterOrg/Youtarr/issues/981)
* return validation errors for unavailable channel grants ([ac3ad33](https://github.com/DialmasterOrg/Youtarr/commit/ac3ad33aeb0e8c87de20b613daa2bdcde14961e5))
* serialize external approvals and recover durable download jobs ([10a9b86](https://github.com/DialmasterOrg/Youtarr/commit/10a9b86e976fb134c1c3a59bda5c7bbaf74e6be5))
* **deps:** bump follow-redirects to 1.16.2 ([4e865d2](https://github.com/DialmasterOrg/Youtarr/commit/4e865d217ad2cf6844a51505d69c4198d3a4b1ff))
* **deps:** update Storybook to 10.6.2 for GHSA-f2ph-cmg5-wxc8 ([d698fb3](https://github.com/DialmasterOrg/Youtarr/commit/d698fb3066b23e659e0e02a9212eece93d782ead))
* shrink and prune the jobs/info metadata cache ([c061603](https://github.com/DialmasterOrg/Youtarr/commit/c061603e37e30689490a06c14296a38e0df14e2e)), closes [#990](https://github.com/DialmasterOrg/Youtarr/issues/990)
* update NFO and info.json on rating change ([ac5b6a7](https://github.com/DialmasterOrg/Youtarr/commit/ac5b6a74b41a8eb0f6c1d319868236e1d5905582)), closes [#990](https://github.com/DialmasterOrg/Youtarr/issues/990) [#990](https://github.com/DialmasterOrg/Youtarr/issues/990)


### Performance Improvements

* batch external request history and verify runtime indexes ([b2213f5](https://github.com/DialmasterOrg/Youtarr/commit/b2213f5d899cd0dc38814164938177788f1483e3))


### Continuous Integration

* bump the github-actions group across 1 directory with 2 updates ([7ca1d93](https://github.com/DialmasterOrg/Youtarr/commit/7ca1d9383e56ed66153821a04871ec99bba966b8))


### Documentation

* Add warning to "Automatic Downloads" section over not running task too often ([51ae377](https://github.com/DialmasterOrg/Youtarr/commit/51ae377115f75c2214ad3c644d859d071668d65c))
* describe the external request lifecycle and executor ([5f48d9c](https://github.com/DialmasterOrg/Youtarr/commit/5f48d9ce65aceb72fc4adc2848d2c7f627940c49))
* Rename 'Every 2 weeks' to 'Twice a month (1st and 15th)' ([5444461](https://github.com/DialmasterOrg/Youtarr/commit/54444616b0406c5e4231bdec92f4df46dfe86e44))
* revise automatic downloads description warning text ([f697dc6](https://github.com/DialmasterOrg/Youtarr/commit/f697dc6a7a4e93f99930e7c57db898167f54c984))
* split CLAUDE.md into path-scoped rules ([4856545](https://github.com/DialmasterOrg/Youtarr/commit/48565459817a1de1215983351a890c10383b7f55))
* update CHANGELOG for v1.90.2 [skip ci] ([758bc0a](https://github.com/DialmasterOrg/Youtarr/commit/758bc0a98109e2b8af07aeb263c1625fe6de4315))


### Code Refactoring

* group external API modules under modules/externalApi ([9380164](https://github.com/DialmasterOrg/Youtarr/commit/93801642f2c1221903284fc23a7a792a219078bf))
* separate external request lifecycle and preserve approval retries ([62eaf05](https://github.com/DialmasterOrg/Youtarr/commit/62eaf055e9ef50ee7dca89854827bb23b05ef0a0))


### Tests

* align external request model indexes with runtime migration ([9140548](https://github.com/DialmasterOrg/Youtarr/commit/914054885fe9bc306c5e42325fa2b307f440642c))
* keep auto-removal route mocks isolated ([9d78863](https://github.com/DialmasterOrg/Youtarr/commit/9d78863f8bc82b6d3881b06739777da8e8e1d742))
* run the request executor only when database tests ask ([8af0111](https://github.com/DialmasterOrg/Youtarr/commit/8af011119fb187d798999ec55e9c1ea57dce206d))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.90.2...v1.91.0

## [v1.90.2](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.90.2) - 2026-10-27

### Bug Fixes

* **deps:** patch body-parser and multer security issues ([d827eed](https://github.com/DialmasterOrg/Youtarr/commit/d827eed7bedf49c21e970028416369668f96f436))
* don't fail videos over an empty subtitle ([4066089](https://github.com/DialmasterOrg/Youtarr/commit/406608989907d6cf023c34741a363405df2d2a44)), closes [#958](https://github.com/DialmasterOrg/Youtarr/issues/958)
* ignore SponsorBlock retry warnings in 403 detection ([51cf95e](https://github.com/DialmasterOrg/Youtarr/commit/51cf95ebd23e2e47cafb71e3f37d5211a0579d9a))
* keep downloaded videos when SponsorBlock is unavailable ([6614851](https://github.com/DialmasterOrg/Youtarr/commit/66148511efc7e6bf22ae1e313ecef9be90173b93))


### Documentation

* update CHANGELOG for v1.90.1 [skip ci] ([18ebb18](https://github.com/DialmasterOrg/Youtarr/commit/18ebb1803263631ccdeccdc3fde3034239aa99f1))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.90.1...v1.90.2

## [v1.90.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.90.1) - 2026-10-22

### Bug Fixes

* move image to Node 22 for eMudhra CA distrust ([30f9262](https://github.com/DialmasterOrg/Youtarr/commit/30f9262fdd748f4aac817862798587f9f89aac40))
* **deps:** bump storybook to 10.6.2 ([489a7fc](https://github.com/DialmasterOrg/Youtarr/commit/489a7fcb127a2b08558c26a95397237aaf191c48))


### Documentation

* update CHANGELOG for v1.90.0 [skip ci] ([c6ee0f3](https://github.com/DialmasterOrg/Youtarr/commit/c6ee0f3de34c62a0fd83475f8bdc570f0236ec29))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.90.0...v1.90.1

## [v1.90.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.90.0) - 2026-10-20

### Features

* add library cleanup hints and path tooltips ([84fb3c8](https://github.com/DialmasterOrg/Youtarr/commit/84fb3c891af4eb71064b1be48f0ea36b95146a1c)), closes [#670](https://github.com/DialmasterOrg/Youtarr/issues/670)
* delete videos from the playlist page ([a2f601f](https://github.com/DialmasterOrg/Youtarr/commit/a2f601fe17d5deaa47a38021c957f48904180d5a))
* separate deleted videos from missing ones ([3e3ba5a](https://github.com/DialmasterOrg/Youtarr/commit/3e3ba5a4e1c55c2f3cf760b3cba3a93b07999b5a)), closes [#670](https://github.com/DialmasterOrg/Youtarr/issues/670)
* **find-videos:** make YouTube search easier to use ([a1bca45](https://github.com/DialmasterOrg/Youtarr/commit/a1bca45ad55b56735195050f1404a9b8c72aec73))


### Bug Fixes

* harden the unmounted-drive guard and trash UI ([ffc6d89](https://github.com/DialmasterOrg/Youtarr/commit/ffc6d89410031eff62580ff72ec3cf920dda3473)), closes [#670](https://github.com/DialmasterOrg/Youtarr/issues/670)
* hide filter chips while inline panel is open ([630c175](https://github.com/DialmasterOrg/Youtarr/commit/630c1758d4cdbc6e24efa383a3ff6861805b8590))
* keep video list button text readable on hover ([b16e7f4](https://github.com/DialmasterOrg/Youtarr/commit/b16e7f4649cec8d91c0893a0b4304a7b6b941557))
* scope the unmounted-drive guard by subfolder ([0eb698a](https://github.com/DialmasterOrg/Youtarr/commit/0eb698ad23efa3023150bf600f6a37954bae9ae5)), closes [#670](https://github.com/DialmasterOrg/Youtarr/issues/670)
* tidy trash wording and label mark as deleted ([006bb04](https://github.com/DialmasterOrg/Youtarr/commit/006bb04bdecab63c47317a6afd9eb92d8f40ff35)), closes [#670](https://github.com/DialmasterOrg/Youtarr/issues/670)
* **deps:** bump follow-redirects to 1.16.1 ([3394eae](https://github.com/DialmasterOrg/Youtarr/commit/3394eaea78a87a05655b284b1bcd69c41e96422a))


### Documentation

* update CHANGELOG for v1.89.0 [skip ci] ([d8379ea](https://github.com/DialmasterOrg/Youtarr/commit/d8379ea0648e0903b985bc06020ed6dae3a0571d))


### Continuous Integration

* bump anthropics/claude-code-action ([fa7b3b6](https://github.com/DialmasterOrg/Youtarr/commit/fa7b3b6d34b8ac1dbf1b7aaca1bd0b57a611812b))
* bump the github-actions group with 15 updates ([a501516](https://github.com/DialmasterOrg/Youtarr/commit/a501516cd02297e92d43536a2cd45bc6b51abf64))
* correct action version comments ([dbbd962](https://github.com/DialmasterOrg/Youtarr/commit/dbbd96281fc7c5afd8ae13e82200af7ccb6fd809))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.89.0...v1.90.0

## [v1.89.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.89.0) - 2026-10-17

### Features

* make the bookmarklet easier to find ([4bb98fc](https://github.com/DialmasterOrg/Youtarr/commit/4bb98fcf322b619148a1cf8b51adeea66b264aad))


### Bug Fixes

* accept video urls opened from a playlist ([c1dbe18](https://github.com/DialmasterOrg/Youtarr/commit/c1dbe18d7083fa7ec9b12e84537c6a81853d9ed4)), closes [#937](https://github.com/DialmasterOrg/Youtarr/issues/937)
* download regional subtitle language variants ([cf333d7](https://github.com/DialmasterOrg/Youtarr/commit/cf333d717f9997fdc10bc99dc2cd6dc16502e363)), closes [#914](https://github.com/DialmasterOrg/Youtarr/issues/914)
* replace custom args denylist with allowlist ([bf2471d](https://github.com/DialmasterOrg/Youtarr/commit/bf2471dea42e54983a0446f412fdf5c949dd2794))
* require a session for WebSocket connections ([b5cee60](https://github.com/DialmasterOrg/Youtarr/commit/b5cee606245ebb457f76ebf270681977b146d5db))


### Continuous Integration

* Add dependabot to repo ([7469cdb](https://github.com/DialmasterOrg/Youtarr/commit/7469cdbba0f901c4e9320aee6e48b7a332cdb47c))


### Documentation

* update CHANGELOG for v1.88.0 [skip ci] ([d7938d5](https://github.com/DialmasterOrg/Youtarr/commit/d7938d552a13dbf4bbc76f7e2b8f18d3d22cf2b6))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.88.0...v1.89.0

## [v1.88.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.88.0) - 2026-10-13

### Features

* add external API persistence foundation ([59cafaf](https://github.com/DialmasterOrg/Youtarr/commit/59cafaf79f5e038aa346a517e5e533aa6eac236a))


### Bug Fixes

* address final external API foundation review ([afe59f9](https://github.com/DialmasterOrg/Youtarr/commit/afe59f93315d0ba4cba3747aba8bfb0fd64cbdf1))
* keep the app up through an internet outage ([cab55bd](https://github.com/DialmasterOrg/Youtarr/commit/cab55bde2029b54509dc9f37761787890a6b5153)), closes [#921](https://github.com/DialmasterOrg/Youtarr/issues/921)
* require a session for the Plex PIN routes ([9c9d957](https://github.com/DialmasterOrg/Youtarr/commit/9c9d9570e51c21a08d49a41ad291d383ae53cc8e))
* show each video once, update proxy-addr ([3c981b4](https://github.com/DialmasterOrg/Youtarr/commit/3c981b4738f51f87ba4b58e7c0ec0b291208d67e)), closes [#922](https://github.com/DialmasterOrg/Youtarr/issues/922)
* use portable JSON literal in API key migration ([18a5c52](https://github.com/DialmasterOrg/Youtarr/commit/18a5c520c6de246f77b607bf816b43e209e16e5d))


### Documentation

* update CHANGELOG for v1.87.1 [skip ci] ([6d76c9a](https://github.com/DialmasterOrg/Youtarr/commit/6d76c9a7d53eedde88471d61e40b63c5cf989b2c))


### Tests

* keep channel model mocks association-compatible ([e2d0a7f](https://github.com/DialmasterOrg/Youtarr/commit/e2d0a7fa6b47d310fef13fbf0bb90ce987f742e1))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.87.1...v1.88.0

## [v1.87.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.87.1) - 2026-10-03

### Bug Fixes

* apply the max rating filter on video lists ([b89a546](https://github.com/DialmasterOrg/Youtarr/commit/b89a5462fa35dbd9c2cfd8ccefd7856f65bbd7c1))
* correct re-download and skip job counts ([2f4a154](https://github.com/DialmasterOrg/Youtarr/commit/2f4a1540fee5574120cc4e0595e2d87c5a879ae1))
* fail flat deletes that leave files behind ([e8c70e0](https://github.com/DialmasterOrg/Youtarr/commit/e8c70e0f8163fc92039a074fd2cdbcc566bd44f0))
* free disk space after a failed download ([87df455](https://github.com/DialmasterOrg/Youtarr/commit/87df455f8fba4e989d5cc3493eef4452b835ef44))
* match video files by their trailing id ([73fca90](https://github.com/DialmasterOrg/Youtarr/commit/73fca905c5ed936aa43cad609454296b8e254926))
* stop flat deletes removing the channel folder ([7c17eb1](https://github.com/DialmasterOrg/Youtarr/commit/7c17eb1fbae63e3b361aa690cc75cd1d410e882c))
* stop silently skipping some downloads ([f08351d](https://github.com/DialmasterOrg/Youtarr/commit/f08351d01678cd7fa17a9962626fda9821a3e6a6)), closes [#909](https://github.com/DialmasterOrg/Youtarr/issues/909)
* surface manual download start failures ([5622d08](https://github.com/DialmasterOrg/Youtarr/commit/5622d08ca5dfb3c98909654266c5ddff4a72e6e4))


### Documentation

* Add contributor Big Flubba for documentation fixes ([771f0bb](https://github.com/DialmasterOrg/Youtarr/commit/771f0bb132610b09248f86c9b6e7f0d07f92f338))
* add portainer setup guide ([a495cce](https://github.com/DialmasterOrg/Youtarr/commit/a495cce16cd0c210e30fc4d59249e3b076dfd419))
* clarify portainer guide from review ([6675d60](https://github.com/DialmasterOrg/Youtarr/commit/6675d60bef5ca608b4c85b41022c2817a5a6f345))
* correct stale setup, backup, and API docs ([89740fd](https://github.com/DialmasterOrg/Youtarr/commit/89740fd0028f01ad8513b51657c40bf3063f890e))
* document CIFS share override setup ([a8802bb](https://github.com/DialmasterOrg/Youtarr/commit/a8802bb0e11d3d8d29933e4e2282488ad698d155))
* keep override file when pinning COMPOSE_FILE ([a9f60c8](https://github.com/DialmasterOrg/Youtarr/commit/a9f60c8b9596788f8339f0ce3c92b7e1cd8b5ff7))
* update CHANGELOG for v1.87.0 [skip ci] ([7ac5eb7](https://github.com/DialmasterOrg/Youtarr/commit/7ac5eb75f9a16740732bbd89c5ac3778edec693c))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.87.0...v1.87.1

## [v1.87.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.87.0) - 2026-09-29

### Features

* add run now for scheduled tasks ([cbccbec](https://github.com/DialmasterOrg/Youtarr/commit/cbccbecfc9f981bebaf08de889732e9f35693aa5)), closes [#892](https://github.com/DialmasterOrg/Youtarr/issues/892)
* redesign scheduling page and time task runs ([b532bb8](https://github.com/DialmasterOrg/Youtarr/commit/b532bb8250ccd95f414d0240943819e5fbbca44e)), closes [#892](https://github.com/DialmasterOrg/Youtarr/issues/892)


### Bug Fixes

* avoid full-library watch status requests ([68ac489](https://github.com/DialmasterOrg/Youtarr/commit/68ac4891d647a78e1ab31c456ee2ecbcbba40a7a))
* harden rescan, library repair, and cookies ([2719ed6](https://github.com/DialmasterOrg/Youtarr/commit/2719ed62e6e4f652feac9297eb3c9b6ea5465b03))
* report only real watch status changes ([d5ba1a7](https://github.com/DialmasterOrg/Youtarr/commit/d5ba1a751453757e1cad0fd6eb14595c0b0d958e)), closes [#892](https://github.com/DialmasterOrg/Youtarr/issues/892)
* tighten rescan, library repair, cookie copies ([571d1f5](https://github.com/DialmasterOrg/Youtarr/commit/571d1f5d8aef1e7551fff6f3722cda9da3635d8e)), closes [#893](https://github.com/DialmasterOrg/Youtarr/issues/893)


### Documentation

* clarify scheduled task descriptions ([570e82d](https://github.com/DialmasterOrg/Youtarr/commit/570e82dd93d18d7fe95d9aad090c8c780fa0f385)), closes [#892](https://github.com/DialmasterOrg/Youtarr/issues/892)
* update CHANGELOG for v1.86.1 [skip ci] ([be1b4c2](https://github.com/DialmasterOrg/Youtarr/commit/be1b4c25e4e45ac0d764f21e8d7e8a10707b067b))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.86.1...v1.87.0

## [v1.86.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.86.1) - 2026-09-27

### Bug Fixes

* pace and back off channel tab count lookups ([84f3943](https://github.com/DialmasterOrg/Youtarr/commit/84f3943b9c4f2f7e457aba2a15bb1b0164b7e8b7)), closes [#865](https://github.com/DialmasterOrg/Youtarr/issues/865)
* refine tab count refresh throttling ([348e3e6](https://github.com/DialmasterOrg/Youtarr/commit/348e3e6bdc6a63e38bd6425bf88dac1ca8b0d198)), closes [#865](https://github.com/DialmasterOrg/Youtarr/issues/865)


### Documentation

* update CHANGELOG for v1.86.0 [skip ci] ([c4fc620](https://github.com/DialmasterOrg/Youtarr/commit/c4fc620a31f32e667b17ed21eb23f52eb6e8eaaf))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.86.0...v1.86.1

## [v1.86.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.86.0) - 2026-09-27

### Features

* add rolling log files and live log level ([026f1d9](https://github.com/DialmasterOrg/Youtarr/commit/026f1d92e7811b0ae278b9c6f911209fa4a998d2)), closes [#883](https://github.com/DialmasterOrg/Youtarr/issues/883)
* pause downloads and prune by storage limits ([4ed6994](https://github.com/DialmasterOrg/Youtarr/commit/4ed699470cc83b191be6507eaa3ada0454cd39be)), closes [#196](https://github.com/DialmasterOrg/Youtarr/issues/196) [#217](https://github.com/DialmasterOrg/Youtarr/issues/217)
* show cookie details and add cookie test ([ea1da1b](https://github.com/DialmasterOrg/Youtarr/commit/ea1da1bd4bca5c992d6b4d9461aab734ae8cd962))
* show downloaded counts for playlists ([db53697](https://github.com/DialmasterOrg/Youtarr/commit/db536979059397a750e61b9bdd73543ae2b07ec0))
* show load more progress on channel tabs ([86648fd](https://github.com/DialmasterOrg/Youtarr/commit/86648fdc425dc72e12bfc3203e7b3caf543be8b3))
* show per-tab download progress for channels ([2d34ebb](https://github.com/DialmasterOrg/Youtarr/commit/2d34ebb529176d249540522c4d0c50bb17253bd6)), closes [#865](https://github.com/DialmasterOrg/Youtarr/issues/865)
* toggle channel auto-download tabs in place ([29ce64c](https://github.com/DialmasterOrg/Youtarr/commit/29ce64cb26aa6d666dcfc57f4b28e65f5639b687))


### Bug Fixes

* address bugs found in turbo fork comparison ([70b53ce](https://github.com/DialmasterOrg/Youtarr/commit/70b53ce7590ebed49f5803a7dc8b52d93ce1bb64)), closes [#880](https://github.com/DialmasterOrg/Youtarr/issues/880)
* channelSettingsModule.js validateAdditionalTags doesn't accept whitespace characters except for normal spaces now and channelSettingsModule.test.js tests for this ([be77c33](https://github.com/DialmasterOrg/Youtarr/commit/be77c33fee88dae0e0fcc2a53a7ffeafa547d716))
* create new additionalTags.js for one source of truth to parse additionalTags in videoDownloadPostProcessFiles.js and channelSettingsModule.js ([091f6e3](https://github.com/DialmasterOrg/Youtarr/commit/091f6e3248ada929ab12647c2ade6a0ff1a7d6ef))
* dedupes video tags from YouTube if they exist in additionalTags already case-insensitively ([005653e](https://github.com/DialmasterOrg/Youtarr/commit/005653e93ac98e6c46155d5e0af987050bb19a7b))
* explain tabs with more loaded than listed ([1b7e525](https://github.com/DialmasterOrg/Youtarr/commit/1b7e5250623f82829b2a5cd9ed014e1ecceac194)), closes [#865](https://github.com/DialmasterOrg/Youtarr/issues/865)
* match free-space preview to real cleanup ([ad9e200](https://github.com/DialmasterOrg/Youtarr/commit/ad9e200313fcfb7b18bc5e9f35392f8f175a0805)), closes [#886](https://github.com/DialmasterOrg/Youtarr/issues/886)
* read yt-dlp output only after it is written ([df78a74](https://github.com/DialmasterOrg/Youtarr/commit/df78a74b98e86b5055f02cf133f099ca53d9d157))
* server/modules/channelSettingsModule.js validateAdditionalTags now validates that additionalTags is a string ([37cc57e](https://github.com/DialmasterOrg/Youtarr/commit/37cc57e40dee3c7ad77c4453ef6065e060de0425))
* updated server/modules/channelSettingsModule.js to trim settings.additional_tags first so that whitespace-only input normalizes to null ([68dffcf](https://github.com/DialmasterOrg/Youtarr/commit/68dffcf9975ba7507c27e3aeb2e1d2f3c2b1417c))


### Tests

* add test for case-insensitive deduping tags in channelSettingsModule.validateAdditionalTags ([adc9f37](https://github.com/DialmasterOrg/Youtarr/commit/adc9f37a79a2bbc26af49370a08dbb4dcf13067e))
* add test for deduping combined additionalTags and tags pulled from YT ([c7575bb](https://github.com/DialmasterOrg/Youtarr/commit/c7575bbeb492e9a2dd6eafc4702412466d543860))
* added additionalTags.test.js for testing the new parseAdditionalTags helper ([15a8d24](https://github.com/DialmasterOrg/Youtarr/commit/15a8d241eda7a61bc4e796f65f3fd465ac9bae15))


### Documentation

* docs/DATABASE.md update for additional_tags ([18d6f24](https://github.com/DialmasterOrg/Youtarr/commit/18d6f24ef8e2d0d4ff7ceb8952396004e81edd48))
* docs/USAGE_GUIDE.md updates for the Tags tab in the Channel Settings Dialog ([8d3f700](https://github.com/DialmasterOrg/Youtarr/commit/8d3f700783a9c97a78b8d81f74fd20cc85e2d3f0))
* update CHANGELOG for v1.85.0 [skip ci] ([46c1701](https://github.com/DialmasterOrg/Youtarr/commit/46c17018fb50ce77369d1f023467587a5db81460))
* updated channels.js swagger schema to include additional_tags ([a84bd31](https://github.com/DialmasterOrg/Youtarr/commit/a84bd3197d1d81da6efbba8f35bb79fcaa684423))
* updated channelSettingsModules.test.js wording ([2df6c3d](https://github.com/DialmasterOrg/Youtarr/commit/2df6c3d038dc5f2478f49cb8822f297778d3cf34))
* updated server/modules/videoDownloadPostProcessFiles.js comment to more accurately reflect the custom tags merge ([0d997dc](https://github.com/DialmasterOrg/Youtarr/commit/0d997dc21dbdfa4038fa60e5a668569e2fbc97bc))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.85.0...v1.86.0

## [v1.85.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.85.0) - 2026-09-24

### Features

* add channel prefix toggle for embedded title ([600fd40](https://github.com/DialmasterOrg/Youtarr/commit/600fd405be7e22056dfa40e1903960fe31ac114f)), closes [#829](https://github.com/DialmasterOrg/Youtarr/issues/829)
* add configurable schedules and run history ([4d98965](https://github.com/DialmasterOrg/Youtarr/commit/4d9896533392f989c78edd02c5e00d517e1739ff)), closes [#837](https://github.com/DialmasterOrg/Youtarr/issues/837)
* choose settings when adding channels ([c6fea7b](https://github.com/DialmasterOrg/Youtarr/commit/c6fea7becb7772cd51c35b339d9e9b51922ec6db)), closes [#595](https://github.com/DialmasterOrg/Youtarr/issues/595) [#864](https://github.com/DialmasterOrg/Youtarr/issues/864)
* describe custom cron schedules in plain words ([316b605](https://github.com/DialmasterOrg/Youtarr/commit/316b605836e87e6d019de753c0c54fa312549552)), closes [#837](https://github.com/DialmasterOrg/Youtarr/issues/837)
* link channels and playlists to youtube ([93da944](https://github.com/DialmasterOrg/Youtarr/commit/93da94439a5c55cedf395d12c4d5b61413152349)), closes [#866](https://github.com/DialmasterOrg/Youtarr/issues/866)


### Bug Fixes

* apply the codec sort to every video download ([33b04bf](https://github.com/DialmasterOrg/Youtarr/commit/33b04bff43520350ac4aa9ea72ae0d36b1d9a39a))
* clarify documentation link errors ([32842e3](https://github.com/DialmasterOrg/Youtarr/commit/32842e358d1b6a25bb5fbb7076d2cf4aeb323338))
* don't crash when config.json can't be watched ([a2ba093](https://github.com/DialmasterOrg/Youtarr/commit/a2ba093a76639493e2eb79d26f9a79e6f7af51f0)), closes [#870](https://github.com/DialmasterOrg/Youtarr/issues/870)
* prefer AVC over AV1 at equal resolution for the default codec ([d76834e](https://github.com/DialmasterOrg/Youtarr/commit/d76834eedf0eb727707c0a8000af502913b9091d))
* use one timestamp for youtube removal checks ([725688c](https://github.com/DialmasterOrg/Youtarr/commit/725688ce470709970c94bb22de7a8f7bc21f5c6c))


### Documentation

* update CHANGELOG for v1.84.1 [skip ci] ([495276e](https://github.com/DialmasterOrg/Youtarr/commit/495276ee78a83f55636cc256dd1da1e55e9d9e88))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.84.1...v1.85.0

## [v1.84.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.84.1) - 2026-09-20

### Bug Fixes

* request json for plex pin authentication ([1264005](https://github.com/DialmasterOrg/Youtarr/commit/12640050ad2feedd09097243a787338d5df27b8f))


### Documentation

* link documentation site in README [skip ci] ([977c594](https://github.com/DialmasterOrg/Youtarr/commit/977c594994edfda148d3a80033c309a059ae8461))
* update CHANGELOG for v1.84.0 [skip ci] ([a035fb2](https://github.com/DialmasterOrg/Youtarr/commit/a035fb20d432c5bb4f93eb6391b041469d2e5252))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.84.0...v1.84.1

## [v1.84.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.84.0) - 2026-09-19

### Features

* enhance documentation link handling with GitHub slugs and heading extraction ([bbc6852](https://github.com/DialmasterOrg/Youtarr/commit/bbc6852fc3a063421e5f44fa181e6d1619ff5b1d))


### Bug Fixes

* align documentation anchors with Docusaurus ([8e6c7e1](https://github.com/DialmasterOrg/Youtarr/commit/8e6c7e1f25ea1c8305d4d99caa2b46b9f9fe8ae4))
* cookie-specific Video unavailable fallback ([6952170](https://github.com/DialmasterOrg/Youtarr/commit/6952170e1ec326c1a580f21099b4855c424c7156))
* embed full upload instant in mp4 metadata ([32dc613](https://github.com/DialmasterOrg/Youtarr/commit/32dc613cced2829578cd18baea51a8c6ab941de9)), closes [#832](https://github.com/DialmasterOrg/Youtarr/issues/832)
* emit one version heading per release entry ([b4ec513](https://github.com/DialmasterOrg/Youtarr/commit/b4ec51373471c670b51827e84d63ec481b9c2f53)), closes [#811](https://github.com/DialmasterOrg/Youtarr/issues/811)
* preserve generated documentation anchors ([43930a5](https://github.com/DialmasterOrg/Youtarr/commit/43930a5476375ddf6506ac9db27d7cabe724b61a))
* preserve temp directory root on cleanup ([a094c31](https://github.com/DialmasterOrg/Youtarr/commit/a094c31b9a0d522235cb6b06c7e2dc3b670b0d50)), closes [#835](https://github.com/DialmasterOrg/Youtarr/issues/835)
* respect TZ env var in console log timestamps ([a7c56ed](https://github.com/DialmasterOrg/Youtarr/commit/a7c56ed77b1485e5d6836b0e3dd4571c6d10e5e7)), closes [#838](https://github.com/DialmasterOrg/Youtarr/issues/838)
* support ctrl-click on subscription channels ([c8220a8](https://github.com/DialmasterOrg/Youtarr/commit/c8220a83b0889673be11e81f32e89c812d8879aa)), closes [#815](https://github.com/DialmasterOrg/Youtarr/issues/815)
* **docs:** correct generated compose instructions ([67066cc](https://github.com/DialmasterOrg/Youtarr/commit/67066cc339f2d57302847e90f4bbed4bb2751384))


### Styles

* render active filter badges below filter panel in video list ([41ce398](https://github.com/DialmasterOrg/Youtarr/commit/41ce398c837244086690c4f2c704bb294d76f7da))


### Code Refactoring

* Replace (majority of) raw query in getVideosPaginated ([a6498f5](https://github.com/DialmasterOrg/Youtarr/commit/a6498f5a5cfc540c559919924e7760f3575eabf0))
* Replace raw query in _flushBackfillUpdates ([a30c8e9](https://github.com/DialmasterOrg/Youtarr/commit/a30c8e92e8d4a911af2a8b08689b95bcb36c50a1))
* Replace raw query in applyVideoUpdates ([b135b72](https://github.com/DialmasterOrg/Youtarr/commit/b135b72bd91f50e24139f417ff1ddbdabf92f8b2))
* Replace raw query in backfillFromDownloadedVideos ([6fb506b](https://github.com/DialmasterOrg/Youtarr/commit/6fb506bd71ede41e6e25a41bc9fb8ab3fc3f3cb9))
* Replace raw query in getAllUniqueChannels ([e6f61a0](https://github.com/DialmasterOrg/Youtarr/commit/e6f61a03e0df92e30d5e8329d9c7e014f3cde8e9))


### Tests

* correct documentation content assertions ([634363a](https://github.com/DialmasterOrg/Youtarr/commit/634363a526c40bc13f583b473af2cbb370d9ab01))
* cover dynamic documentation sources and anchors ([3c2785b](https://github.com/DialmasterOrg/Youtarr/commit/3c2785bc4eabb6b05f7dd092508e0436480a04ad))
* derive documentation coverage from eligible sources ([05439bb](https://github.com/DialmasterOrg/Youtarr/commit/05439bb583e0702028f540bf062023e6b40d0e37))
* include the upstream Asustor documentation ([981bf71](https://github.com/DialmasterOrg/Youtarr/commit/981bf71b5fcc5ed5f6dcbbf0f25369a33a3a9569))
* match locale sorted documentation sources ([20d175b](https://github.com/DialmasterOrg/Youtarr/commit/20d175b00e87fac53187c373c0398fdb25c8012f))


### Documentation

* add automated branded Docusaurus site ([3dc75c0](https://github.com/DialmasterOrg/Youtarr/commit/3dc75c0f15f0a4d30faef55b0a43a3189c255c66))
* Fix typos in .env.example comments ([cc784a5](https://github.com/DialmasterOrg/Youtarr/commit/cc784a5e5ab06f816af6e41d39903c7ea8f071c4))
* Fix typos in docker-compose.external-db.yml comments ([5856487](https://github.com/DialmasterOrg/Youtarr/commit/58564870f093657183fa6d4586800816edd61808))
* Fix typos in docker-compose.yml comments ([26912db](https://github.com/DialmasterOrg/Youtarr/commit/26912db168d734fd78c39b3b526b333645bac02f))
* preserve upstream package formatting ([012bead](https://github.com/DialmasterOrg/Youtarr/commit/012bead9eabc9314b33fbd8159d779206034e1f5))
* update CHANGELOG for v1.83.1 [skip ci] ([636a2b0](https://github.com/DialmasterOrg/Youtarr/commit/636a2b0d5aff157621a7c0ecddc6a9e1a8853acb))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.83.1...v1.84.0

## [v1.83.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.83.1) - 2026-09-15

### Bug Fixes

* collation migration failing on newer mariadb ([3f92739](https://github.com/DialmasterOrg/Youtarr/commit/3f92739885ab41dda60dfa65110755d2aed37d05))


### Documentation

* update CHANGELOG for v1.83.0 [skip ci] ([3616d9e](https://github.com/DialmasterOrg/Youtarr/commit/3616d9e702383bfbaf68b068df0801633a7e21d5))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.83.0...v1.83.1

## [v1.83.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.83.0) - 2026-09-15

### Features

* rework playlist auto-download starting point ([8126a54](https://github.com/DialmasterOrg/Youtarr/commit/8126a54523305a1e17749454b42fd2900bdb10a0)), closes [#804](https://github.com/DialmasterOrg/Youtarr/issues/804)


### Bug Fixes

* 360p-only downloads when cookies are enabled ([a29ae65](https://github.com/DialmasterOrg/Youtarr/commit/a29ae657ad032ca9cb959be7e9077a8adb3224c6)), closes [#799](https://github.com/DialmasterOrg/Youtarr/issues/799)
* bump multer and js-yaml to clear npm audit ([db030ef](https://github.com/DialmasterOrg/Youtarr/commit/db030ef996a85491a6993ed3f1d82f2a7e64538e))
* normalize legacy table collations on startup ([10cf9a8](https://github.com/DialmasterOrg/Youtarr/commit/10cf9a8b7d4bcc4265ac265317f930b979c1da6d))


### Documentation

* update CHANGELOG for v1.82.1 [skip ci] ([7240478](https://github.com/DialmasterOrg/Youtarr/commit/724047873ff61d08b14817e93b659341cfdde178))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.82.1...v1.83.0

## [v1.82.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.82.1) - 2026-09-14

### Bug Fixes

* Change sleep subtitles duration from 2 to 5 seconds ([ee0f233](https://github.com/DialmasterOrg/Youtarr/commit/ee0f2334cc47538a05e864cfd84afa1efe5e93d8))
* Increase subtitle request delay to 5 seconds to prevent 429 errors ([3172d91](https://github.com/DialmasterOrg/Youtarr/commit/3172d918a1bb29b09e1135d8bb0c29d3657f8fa0))


### Documentation

* update CHANGELOG for v1.82.0 [skip ci] ([4ff273b](https://github.com/DialmasterOrg/Youtarr/commit/4ff273b50ffc63a8b43be8ddb36bf390f01671a4))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.82.0...v1.82.1

## [v1.82.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.82.0) - 2026-09-08

### Features

* rewrite backup and restore for reliability ([69ddcbe](https://github.com/DialmasterOrg/Youtarr/commit/69ddcbeb2c475a3a6d1e1b63e4ffbf88ade45c72))
* show queued/downloading status per video ([ed882cc](https://github.com/DialmasterOrg/Youtarr/commit/ed882cce8b24640cba107a7c9f880d60dd758718)), closes [#577](https://github.com/DialmasterOrg/Youtarr/issues/577)
* support externally managed cookie files ([6fcb8ad](https://github.com/DialmasterOrg/Youtarr/commit/6fcb8ada2df68094a4caba33802cb448a1b463cc)), closes [#772](https://github.com/DialmasterOrg/Youtarr/issues/772)


### Bug Fixes

* recover interrupted table renames ([2660bcb](https://github.com/DialmasterOrg/Youtarr/commit/2660bcbd8d08bddaac5c528ce95694290a46da94)), closes [#797](https://github.com/DialmasterOrg/Youtarr/issues/797)
* sync Jellyfin videos inside collections ([cdaf41d](https://github.com/DialmasterOrg/Youtarr/commit/cdaf41def650bb8af406e6f184d95e12c36d9780)), closes [#794](https://github.com/DialmasterOrg/Youtarr/issues/794)
* update mysql2 to clear security audit ([047d119](https://github.com/DialmasterOrg/Youtarr/commit/047d119dafc20351b924b818c1b6a525856a9e17))
* warn downgrades require restoring a backup ([adc5dff](https://github.com/DialmasterOrg/Youtarr/commit/adc5dfffd0a6dcd84d228f54af2dcfb1bf4ba33d)), closes [#797](https://github.com/DialmasterOrg/Youtarr/issues/797)


### Documentation

* mark jobs uuid collation helper as legacy ([e186804](https://github.com/DialmasterOrg/Youtarr/commit/e186804541e161f42df93d8efbdf78d50c7e8112)), closes [#797](https://github.com/DialmasterOrg/Youtarr/issues/797)
* update CHANGELOG for v1.81.1 [skip ci] ([8d4c5f8](https://github.com/DialmasterOrg/Youtarr/commit/8d4c5f8c0b2e6928ae9b758d08841e9a569bd9bf))


### Code Refactoring

* Rename tables & columns to snake_case ([1f475ae](https://github.com/DialmasterOrg/Youtarr/commit/1f475ae0023a8fb0b17b6cfb1c093f410a705afe))
* Rename tables & columns to snake_case ([2abf3d8](https://github.com/DialmasterOrg/Youtarr/commit/2abf3d8b3c898573279ef3776a3948dc2f2d2baa))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.81.1...v1.82.0

## [v1.81.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.81.1) - 2026-09-01

### Bug Fixes

* repair jobs uuid fk collation on existing dbs ([6eee944](https://github.com/DialmasterOrg/Youtarr/commit/6eee94481d531dd44fb8df597377f1c3296d21a0))
* stop counting subtitle timeouts as failed ([7c6d111](https://github.com/DialmasterOrg/Youtarr/commit/7c6d111eeead55d81a8f3da137135ceac3dc4b7b)), closes [#793](https://github.com/DialmasterOrg/Youtarr/issues/793)
* support Jellyfin 12.0 API key auth ([8a8f675](https://github.com/DialmasterOrg/Youtarr/commit/8a8f675dc76c19e4531ab60f23ecf94803d48338)), closes [#789](https://github.com/DialmasterOrg/Youtarr/issues/789)


### Documentation

* update CHANGELOG for v1.81.0 [skip ci] ([27f9b26](https://github.com/DialmasterOrg/Youtarr/commit/27f9b26e8e8f6fcd0a089a6563f2492629029de6))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.81.0...v1.81.1

## [v1.81.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.81.0) - 2026-08-28

### Features

* suggest playlists for releases-only channels ([dc984ca](https://github.com/DialmasterOrg/Youtarr/commit/dc984caabd4c1ed5c9a78606a44270d523504188)), closes [#616](https://github.com/DialmasterOrg/Youtarr/issues/616)


### Bug Fixes

* download progress stuck during processing ([2da339d](https://github.com/DialmasterOrg/Youtarr/commit/2da339d25a780bbc1bcab97b2f6be4f378f290c4)), closes [#749](https://github.com/DialmasterOrg/Youtarr/issues/749)


### Documentation

* update CHANGELOG for v1.80.0 [skip ci] ([587de1f](https://github.com/DialmasterOrg/Youtarr/commit/587de1f5da1a27168f7bf9eaa732dcd0b64b8054))
* update docs for v1.80.0 [skip ci] ([95b95f3](https://github.com/DialmasterOrg/Youtarr/commit/95b95f3c802f3f46e96cf6c79b03c098ffef45b4))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.80.0...v1.81.0

## [v1.80.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.80.0) - 2026-08-22

### Features

* add channel-level auto-removal protection ([87ae5fe](https://github.com/DialmasterOrg/Youtarr/commit/87ae5fee74a721b214805a3c08140ff400f8bc19)), closes [#748](https://github.com/DialmasterOrg/Youtarr/issues/748)
* add year tag to video NFO files ([c1bfb44](https://github.com/DialmasterOrg/Youtarr/commit/c1bfb442856f51774696aa1ab4b3881ebedc7cf7))
* clarify channel auto-download requirements ([a6466a5](https://github.com/DialmasterOrg/Youtarr/commit/a6466a5fd6eeda552d519a27eb4b192b22e94d18))
* clarify subfolder add flow in settings ([41b2d78](https://github.com/DialmasterOrg/Youtarr/commit/41b2d7829516f0be1e7931fd321d721d4eae5b50))


### Bug Fixes

* add OCI source label to release image ([f432a22](https://github.com/DialmasterOrg/Youtarr/commit/f432a223ac14d5f1f38f8963c8cd5b0d8accb388)), closes [#768](https://github.com/DialmasterOrg/Youtarr/issues/768)


### Documentation

* add Asustor App Central platform guide ([10e96af](https://github.com/DialmasterOrg/Youtarr/commit/10e96afa3c933fe946856df9dcfb79b1cb420884))
* update CHANGELOG for v1.79.0 [skip ci] ([6debab5](https://github.com/DialmasterOrg/Youtarr/commit/6debab5d24efcc9560c0d998854f9b2169a108fb))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.79.0...v1.80.0

## [v1.79.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.79.0) - 2026-08-19

### Features

* add yt-dlp stable/nightly update channel ([b7b325c](https://github.com/DialmasterOrg/Youtarr/commit/b7b325cd98fe21c85e990e07fd9dc9b58f5159fe))


### Bug Fixes

* persist download history across restarts ([c8159e2](https://github.com/DialmasterOrg/Youtarr/commit/c8159e2c67a7c84c29468d42aa7b2335b5d710cf)), closes [#762](https://github.com/DialmasterOrg/Youtarr/issues/762)
* show failed video info in download history ([cb6a151](https://github.com/DialmasterOrg/Youtarr/commit/cb6a1515d948c1419036a9dcb63a83617a118901)), closes [#762](https://github.com/DialmasterOrg/Youtarr/issues/762)


### Build Systems

* bump js-yaml to 4.3.1 to clear security audit ([0221f4d](https://github.com/DialmasterOrg/Youtarr/commit/0221f4dd58908e869658691016cc9510f0b26081)), closes [#762](https://github.com/DialmasterOrg/Youtarr/issues/762)


### Documentation

* update CHANGELOG for v1.78.0 [skip ci] ([3501e4f](https://github.com/DialmasterOrg/Youtarr/commit/3501e4f1f1f485780903a92e7522d26ad4ee481d))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.78.0...v1.79.0

## [v1.78.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.78.0) - 2026-08-07

### Features

* add backdrop images for Emby and Jellyfin ([63e6b1f](https://github.com/DialmasterOrg/Youtarr/commit/63e6b1fd4e6aa489b0d24a4c960062750c28a16a)), closes [#753](https://github.com/DialmasterOrg/Youtarr/issues/753)


### Bug Fixes

* restore utf8mb4_bin on jobs uuid fk columns ([d0759d3](https://github.com/DialmasterOrg/Youtarr/commit/d0759d304bebebbd27be580391748451844bb41f)), closes [#752](https://github.com/DialmasterOrg/Youtarr/issues/752)


### Build Systems

* bump brace-expansion and ip-address for npm audit ([c7f4938](https://github.com/DialmasterOrg/Youtarr/commit/c7f4938e92c8a8b25b743ca6989c4356a0612c20)), closes [#752](https://github.com/DialmasterOrg/Youtarr/issues/752)


### Documentation

* qualify channel .m3u import by library type [skip ci] ([e4ed1c3](https://github.com/DialmasterOrg/Youtarr/commit/e4ed1c323889bbe648e3a6d687c5f5838757aa8f))
* qualify channel .m3u import by library type [skip ci] ([9681a05](https://github.com/DialmasterOrg/Youtarr/commit/9681a05f6f63c7f40f7708bbd124b304e2f8a416))
* update CHANGELOG for v1.77.0 [skip ci] ([7d3b962](https://github.com/DialmasterOrg/Youtarr/commit/7d3b962145bfbbbd9d404bf06f03ad8075782e28))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.77.0...v1.78.0

## [v1.77.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.77.0) - 2026-07-25

### Features

* add per-channel .m3u playlist generation ([20c45c7](https://github.com/DialmasterOrg/Youtarr/commit/20c45c798125b8dfbc538d4cb17285149a95638d)), closes [#357](https://github.com/DialmasterOrg/Youtarr/issues/357)
* add watched and keep-recent auto-removal ([77f9efb](https://github.com/DialmasterOrg/Youtarr/commit/77f9efb99fff1dde7971574c1896360e274d78f5)), closes [#316](https://github.com/DialmasterOrg/Youtarr/issues/316)
* bulk re-download from videos page selection ([9186d6a](https://github.com/DialmasterOrg/Youtarr/commit/9186d6a88823b4db70e523f40d8af2ace4b7fb5f)), closes [#578](https://github.com/DialmasterOrg/Youtarr/issues/578)
* capture and show downloaded video resolution ([cf74325](https://github.com/DialmasterOrg/Youtarr/commit/cf74325043b2ac956d489523e558d85f6793184d)), closes [#578](https://github.com/DialmasterOrg/Youtarr/issues/578)
* clearer nav labels, mobile subnav scroll hint ([bf9328f](https://github.com/DialmasterOrg/Youtarr/commit/bf9328f9403dfcadd50aa3d38d6c77b1a68f53b5))
* keep the download activity page accurate ([7a8cfbc](https://github.com/DialmasterOrg/Youtarr/commit/7a8cfbc6d8b6a6fa93d0ba241552a8238f1f28c7))


### Performance Improvements

* run backfill ffprobes 4 at a time ([9383aee](https://github.com/DialmasterOrg/Youtarr/commit/9383aeeb2e318ec701cfa41743dcf2f75455694f)), closes [#578](https://github.com/DialmasterOrg/Youtarr/issues/578)


### Documentation

* update CHANGELOG for v1.76.1 [skip ci] ([8103449](https://github.com/DialmasterOrg/Youtarr/commit/8103449a3475b5cd04bd74380d5f931cf3d60c9a))
* warn against enabling nfo metadata savers ([75569a9](https://github.com/DialmasterOrg/Youtarr/commit/75569a955f24dd0551eab5308fb83d62f5a53544)), closes [#696](https://github.com/DialmasterOrg/Youtarr/issues/696)

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.76.1...v1.77.0

## [v1.76.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.76.1) - 2026-07-20

### Bug Fixes

* surface emby/jellyfin api key auth failures ([1420bd1](https://github.com/DialmasterOrg/Youtarr/commit/1420bd1803cba5f64742a5bd07b5d593f3e73f40))


### Documentation

* update CHANGELOG for v1.76.0 [skip ci] ([ee965d4](https://github.com/DialmasterOrg/Youtarr/commit/ee965d4d644a6eb695a6da17aadea12bb884eb03))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.76.0...v1.76.1

## [v1.76.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.76.0) - 2026-07-19

### Features

* auto-refresh download history page ([246099c](https://github.com/DialmasterOrg/Youtarr/commit/246099cd773797462e2ddf4b93e4f4dabba33e77))
* filter video listings by watched status ([174dc5d](https://github.com/DialmasterOrg/Youtarr/commit/174dc5d6aa9a7f834229076fb319af6d7f1cf185)), closes [#706](https://github.com/DialmasterOrg/Youtarr/issues/706)
* show watched chip on playlist page videos ([6a0fa89](https://github.com/DialmasterOrg/Youtarr/commit/6a0fa89af7867719bacb1af6fe7dec2621222a16)), closes [#706](https://github.com/DialmasterOrg/Youtarr/issues/706)
* sync watch status for all media server users ([20bb6b1](https://github.com/DialmasterOrg/Youtarr/commit/20bb6b1f2ef68d1303f473d941164d54c69206b7)), closes [#706](https://github.com/DialmasterOrg/Youtarr/issues/706)
* sync watch status from media servers ([56edc40](https://github.com/DialmasterOrg/Youtarr/commit/56edc40485b08244b0968374892368e7e2740bfb)), closes [#706](https://github.com/DialmasterOrg/Youtarr/issues/706)


### Bug Fixes

* correct watched-threshold info in ui and docs ([2924e61](https://github.com/DialmasterOrg/Youtarr/commit/2924e615038c0e3cb9a5df11a7503a98c66c77f6)), closes [#706](https://github.com/DialmasterOrg/Youtarr/issues/706)
* hide channel toolbar in playlists view ([bd8ece6](https://github.com/DialmasterOrg/Youtarr/commit/bd8ece67523c46d8ed28e568314250c9e35e4af2))
* sync emby last-watched time and play count ([c450d68](https://github.com/DialmasterOrg/Youtarr/commit/c450d6899bf1c128f0b97f60245c5bcbdab5ca8c)), closes [#706](https://github.com/DialmasterOrg/Youtarr/issues/706)
* sync watch status for missing videos ([2de2f61](https://github.com/DialmasterOrg/Youtarr/commit/2de2f61c8c5d135beeb4a48656eb53710a62b257)), closes [#706](https://github.com/DialmasterOrg/Youtarr/issues/706)
* unhandled yt-dlp spawn error crashing tests ([ca49e14](https://github.com/DialmasterOrg/Youtarr/commit/ca49e14c74f9a166d970edccaf6a461bc477a551)), closes [#653](https://github.com/DialmasterOrg/Youtarr/issues/653)
* watched chip missing from mobile videos list ([ab939d1](https://github.com/DialmasterOrg/Youtarr/commit/ab939d1511762e9fec04aaa7fbf22ce03f8efe79)), closes [#706](https://github.com/DialmasterOrg/Youtarr/issues/706)


### Code Refactoring

* decompose channelModule into sub-modules ([9082862](https://github.com/DialmasterOrg/Youtarr/commit/90828621d22afe3b95604b25a58af70a2ecf5f56)), closes [#653](https://github.com/DialmasterOrg/Youtarr/issues/653)


### Documentation

* add watch status sync to the user docs ([a570350](https://github.com/DialmasterOrg/Youtarr/commit/a570350c366f77edd0dd04726ecb9c856d2dec97)), closes [#706](https://github.com/DialmasterOrg/Youtarr/issues/706)
* link to youtarr.com homepage in readme ([599fe46](https://github.com/DialmasterOrg/Youtarr/commit/599fe460e84cd37691a069e871920f0c815cc954))
* update CHANGELOG for v1.75.0 [skip ci] ([fb06f45](https://github.com/DialmasterOrg/Youtarr/commit/fb06f45603235279f1782da1329a1461d7365c09))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.75.0...v1.76.0

## [v1.75.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.75.0) - 2026-07-14

### Features

* add global flat folder structure option ([eb6a073](https://github.com/DialmasterOrg/Youtarr/commit/eb6a0730befea3f3d6b03b8298d2d025e1659545)), closes [#692](https://github.com/DialmasterOrg/Youtarr/issues/692)
* add in-app youtube channel search ([f56cf23](https://github.com/DialmasterOrg/Youtarr/commit/f56cf231e73e8b0f5e31c82e296b86859e3aa4d7)), closes [#545](https://github.com/DialmasterOrg/Youtarr/issues/545)
* add video only override to download dialog ([9db17bd](https://github.com/DialmasterOrg/Youtarr/commit/9db17bda9ea4f4402b351f8cf349aa7de85cbb4a)), closes [#711](https://github.com/DialmasterOrg/Youtarr/issues/711)
* support mp3 playback in video modal ([ba4e765](https://github.com/DialmasterOrg/Youtarr/commit/ba4e765a3b76a2d5aa37ef6b22e5a22e2c8d7849))


### Bug Fixes

* honor channel settings for manual downloads ([f2e8b98](https://github.com/DialmasterOrg/Youtarr/commit/f2e8b988336293f810f40c7b770f18d870e36495)), closes [#692](https://github.com/DialmasterOrg/Youtarr/issues/692)


### Documentation

* make recent changelog entries user-facing [skip ci] ([7c45ad2](https://github.com/DialmasterOrg/Youtarr/commit/7c45ad2c00a5d5795d2d5ba1038d30305837df8a))
* update CHANGELOG for v1.74.0 [skip ci] ([f5fd5a7](https://github.com/DialmasterOrg/Youtarr/commit/f5fd5a723f583a91d2460038136621927e99ddc9))
* Update comparsion doc Github info ([0604943](https://github.com/DialmasterOrg/Youtarr/commit/06049434e5492edf6694179a3948eae5ef904b9a))
* Update Youtarr comparison document ([cee3c8f](https://github.com/DialmasterOrg/Youtarr/commit/cee3c8fd0fd680e29e520b6bfe938ecbd5718515))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.74.0...v1.75.0

## [v1.74.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.74.0) - 2026-07-10

### Features

* Playlists have a new Sort Order setting: keep YouTube's playlist order or reverse it, so playlists that add new videos at the top can play oldest-first in media server playlists and .m3u files ([95fe232](https://github.com/DialmasterOrg/Youtarr/commit/95fe232942765084b44c7cadd1c80e966ae7bf1d)), closes [#687](https://github.com/DialmasterOrg/Youtarr/issues/687)


### Bug Fixes

* The new Plex TV Series filename preset (added in [#605](https://github.com/DialmasterOrg/Youtarr/pull/605)) now caps video titles at 64 bytes like the other presets, so long titles no longer trigger the oversized-title warning or produce paths too long for Plex on Windows ([a6c05d0](https://github.com/DialmasterOrg/Youtarr/commit/a6c05d0d178be44660e0362b3a6e1cd6f1de88e5))
* The playlist page help text now explains that "Refresh from YouTube" re-checks the entire playlist, and that large playlists can take a few minutes ([0c363fa](https://github.com/DialmasterOrg/Youtarr/commit/0c363fa9a1e61804b505deef95a7b2a02366bf23)), closes [#699](https://github.com/DialmasterOrg/Youtarr/issues/699)
* Downloads to FUSE-backed storage (rclone mounts and similar) no longer get stuck retrying a failing file move; moves and copies now fall back to a plain copy that these mounts accept ([bc5b9c6](https://github.com/DialmasterOrg/Youtarr/commit/bc5b9c681ed850a5a6666d57d6aa540ae3a1a773)), closes [#370](https://github.com/DialmasterOrg/Youtarr/issues/370) [#693](https://github.com/DialmasterOrg/Youtarr/issues/693)
* Playlist download runs that find nothing new no longer clutter Download History; like channel runs, they only show when "Show jobs with no videos" is checked ([43527d8](https://github.com/DialmasterOrg/Youtarr/commit/43527d831498c20aed7e5382c4ec3e388e9a3071))
* Playlist auto-downloads now catch new videos added anywhere in a playlist, not just at the end. Refreshes also fetch the full playlist (up to 5000 videos), playlist-only setups no longer record a failed channel job every cycle, and the playlist page gets clearer sort options and progress indicators ([f0b8c56](https://github.com/DialmasterOrg/Youtarr/commit/f0b8c56613f324c456dbc88bafc07d4d829b7c7c)), closes [#680](https://github.com/DialmasterOrg/Youtarr/issues/680)
* Audio-only (MP3) playlists now sync to Plex, Jellyfin, and Emby as music playlists and show up in .m3u files; previously they never synced at all. Syncing audio requires a music library covering your output directory. Also adds a downloaded / not downloaded filter to the playlist page ([bde4653](https://github.com/DialmasterOrg/Youtarr/commit/bde46533cfcaa58c28a969700fdc3c9ef9b3dc6b)), closes [#699](https://github.com/DialmasterOrg/Youtarr/issues/699)
* A playlist's Download Type setting now decides whether it syncs as a music or video playlist, instead of guessing from the files on disk; one video download can no longer flip a music playlist to video, and the playlist page shows how many items don't match the playlist's type ([9647c86](https://github.com/DialmasterOrg/Youtarr/commit/9647c8623e7c9fc7efff102fcc8a8aa0d86559f4)), closes [#699](https://github.com/DialmasterOrg/Youtarr/issues/699)


### Documentation

* update CHANGELOG for v1.73.0 [skip ci] ([7e88b16](https://github.com/DialmasterOrg/Youtarr/commit/7e88b1689cf580f8233f9893733ff38e137ed0d5))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.73.0...v1.74.0

## [v1.73.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.73.0) - 2026-07-04

### Features

* Playlists can now be removed from the Subscriptions page. Auto-downloads stop and the playlist disappears from the UI, but downloaded videos, media server playlists, and .m3u files are left alone; re-subscribing restores the playlist with its saved settings ([5f372ec](https://github.com/DialmasterOrg/Youtarr/commit/5f372ec9304eff10cb5a4c02abb43f696e36e05d)), closes [#676](https://github.com/DialmasterOrg/Youtarr/issues/676)
* The header now shows an animated indicator whenever a download is running or queued; clicking it opens the activity page ([2d48838](https://github.com/DialmasterOrg/Youtarr/commit/2d48838bc93447dc76fc6bf5d4153be5b9ce4e85))
* Channel pages have a new "Download All" button that queues every video from a tab you haven't downloaded before, showing an accurate video count before you confirm. Large channels can take days, so these jobs are exempt from the usual 6-hour runtime cap ([6e131fd](https://github.com/DialmasterOrg/Youtarr/commit/6e131fdb0e1de7be3f26791110ec0907bfb454c3)), closes [#660](https://github.com/DialmasterOrg/Youtarr/issues/660)
* Failed downloads now show a plain-language likely cause and suggested fix (for example, YouTube bot checks or stale cookies) in Download History, live progress, and notifications, instead of only the raw yt-dlp error ([e6a3612](https://github.com/DialmasterOrg/Youtarr/commit/e6a36121d3de54185eaa43010c31dd34497a386f)), closes [#672](https://github.com/DialmasterOrg/Youtarr/issues/672)
* Playlist pages have a new "Load More" button that fetches the complete playlist (up to 5000 videos); previously only the first 100 videos were ever shown ([9d5d6c5](https://github.com/DialmasterOrg/Youtarr/commit/9d5d6c5dcb6daa6e820f13a8e9b97c0ee7ea94d6)), closes [#682](https://github.com/DialmasterOrg/Youtarr/issues/682)
* A new download setting can write -fanart.jpg files from video thumbnails, which some media server clients (like Plex on NVIDIA Shield) use for background previews ([99a72aa](https://github.com/DialmasterOrg/Youtarr/commit/99a72aa43872e153dbb71edff5a7b2b2c4e3f4eb))
* Videos that fail mid-download with an HTTP 403 error are automatically retried in a follow-up job, since a fresh attempt usually succeeds; a new setting controls how many retries are allowed (0-3, default 1) ([3a18648](https://github.com/DialmasterOrg/Youtarr/commit/3a18648667b873e8306d12a8046d6eeb88500aaa)), closes [#672](https://github.com/DialmasterOrg/Youtarr/issues/672)
* Subfolders are now saved permanently, so folders created in settings no longer disappear on refresh and every subfolder picker shows the same list; a new Manage Subfolders dialog shows where each folder is used and lets you delete unused ones ([b82befe](https://github.com/DialmasterOrg/Youtarr/commit/b82befe6b9977f0decb374158e569af0963315c0)), closes [#679](https://github.com/DialmasterOrg/Youtarr/issues/679)
* Videos now appear on the Videos, Channel, and Playlist pages as each download finishes, instead of only after the whole batch completes. Audio-only downloads also now count as downloaded on playlist pages ([a6e0bdf](https://github.com/DialmasterOrg/Youtarr/commit/a6e0bdf87a4bf0a707271b520bc66e34602db226)), closes [#662](https://github.com/DialmasterOrg/Youtarr/issues/662)


### Documentation

* update CHANGELOG for v1.72.1 [skip ci] ([789f6a1](https://github.com/DialmasterOrg/Youtarr/commit/789f6a186d3ccaeb66e3a624eaeb479b54859cf6))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.72.1...v1.73.0

## [v1.72.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.72.1) - 2026-06-27

### Bug Fixes

* Enabling Shorts auto-download on channels that only have a Shorts tab now saves correctly instead of failing with a validation error ([f6df56a](https://github.com/DialmasterOrg/Youtarr/commit/f6df56a54d8487b0c4924c23756e3acba05ce0e4)), closes [#671](https://github.com/DialmasterOrg/Youtarr/issues/671)


### Documentation

* update CHANGELOG for v1.72.0 [skip ci] ([6411280](https://github.com/DialmasterOrg/Youtarr/commit/6411280f776540ebf5499afec4a9dd56723e9299))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.72.0...v1.72.1

## [v1.72.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.72.0) - 2026-06-21

### Features

* Downloaded indicators now look the same everywhere: distinct icons for video and audio files, the full file path in the tooltip, and playlist videos use the same indicator instead of a generic "Downloaded" chip ([f54983e](https://github.com/DialmasterOrg/Youtarr/commit/f54983eb4fdf015c8e2081213cc64b488889f9f9)), closes [#666](https://github.com/DialmasterOrg/Youtarr/issues/666)


### Bug Fixes

* Titles and channel names in YouTube search results now show apostrophes and other special characters correctly instead of raw HTML codes like `&#39;` ([9e4c68c](https://github.com/DialmasterOrg/Youtarr/commit/9e4c68cd9eee5428aedc2b53e550ea27ef74515d)), closes [#39](https://github.com/DialmasterOrg/Youtarr/issues/39) [#652](https://github.com/DialmasterOrg/Youtarr/issues/652)
* Removed channels, including the hidden ones playlists create behind the scenes, no longer override playlist and global download settings; resolution, audio format, subfolder, and rating now resolve from settings you can actually see and change ([e211451](https://github.com/DialmasterOrg/Youtarr/commit/e211451a08064c8ed736f94767ec2e958bfb62b1)), closes [#663](https://github.com/DialmasterOrg/Youtarr/issues/663)
* Upgrading older installs no longer fails the full-Unicode database migration on tables with foreign keys ([295be30](https://github.com/DialmasterOrg/Youtarr/commit/295be301aa3e7091ee0bc4a0035c622714d40d88)), closes [#658](https://github.com/DialmasterOrg/Youtarr/issues/658)
* Tapping the downloaded indicator on a video no longer also selects that video ([9c9fcfd](https://github.com/DialmasterOrg/Youtarr/commit/9c9fcfd5edb7922b7998eaf0be5aa123e432d52b)), closes [#666](https://github.com/DialmasterOrg/Youtarr/issues/666)


### Build Systems

* **deps:** Updated multer to 2.2.0 to patch two high-severity denial-of-service advisories ([61ee9aa](https://github.com/DialmasterOrg/Youtarr/commit/61ee9aa397fd068eaf928b022e4a25c4a1ecd965))
* **deps:** Pinned form-data to 4.0.6 to clear a high-severity security advisory pulled in through axios ([077e599](https://github.com/DialmasterOrg/Youtarr/commit/077e5998b11d8c6af5cf4465d1263360df633484)), closes [#654](https://github.com/DialmasterOrg/Youtarr/issues/654)


### Documentation

* The Unraid install guide now points at the actively maintained community template instead of a stale copy ([6ea90ad](https://github.com/DialmasterOrg/Youtarr/commit/6ea90adfd903c16e6257eab1f2718953b4bc67d4))
* update CHANGELOG for v1.71.0 [skip ci] ([4b89e45](https://github.com/DialmasterOrg/Youtarr/commit/4b89e45d9d00aac92d99b0b2828b5a8ec7052cfd))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.71.0...v1.72.0

## [v1.71.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.71.0) - 2026-06-14

### Features

* Internal: new channel records now start with their duration, title filter, and audio format fields initialized ([565a686](https://github.com/DialmasterOrg/Youtarr/commit/565a6866a3451827a00dfbd29a2729cff04b9755))
* "playlists" can no longer be used as a subfolder name; it's reserved for Youtarr's generated playlist files ([5adc508](https://github.com/DialmasterOrg/Youtarr/commit/5adc508bbd066bcbe92f424b8e4a0543a55d918a))
* The Jellyfin/Emby user picker is now a dropdown that loads accounts when opened and shows the saved user's name instead of a raw ID, with manual entry as a fallback; the API key field is masked without triggering the browser's password manager ([4e75b50](https://github.com/DialmasterOrg/Youtarr/commit/4e75b5062670acafa948605a8c62673f212ca1ad)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* Added the Jellyfin and Emby connection settings (URL, API key, user, and video libraries); both API keys are redacted from all log output ([7ca409d](https://github.com/DialmasterOrg/Youtarr/commit/7ca409d38283cb138640c73323d2fe427d011104))
* Scheduled download runs now check playlists for new videos right after channels ([0466f02](https://github.com/DialmasterOrg/Youtarr/commit/0466f023039ccd05c21c8e9de9e0e24c0ef70b0b))
* Internal: added the database tables that track playlists, their videos, and media server sync state ([b8604a5](https://github.com/DialmasterOrg/Youtarr/commit/b8604a5d9306f39b8af041d14a0a4945bc4d68a3))
* Playlist downloads skip videos that are already downloaded or ignored, and track the source channel for videos whose channel isn't subscribed ([a752a3c](https://github.com/DialmasterOrg/Youtarr/commit/a752a3ced224f993378c41b8ed53916148edb101))
* Scheduled and manual download runs now include auto-download playlists alongside channels; playlists refresh from YouTube first, download only the newest videos, and honor manual override settings ([e39baa0](https://github.com/DialmasterOrg/Youtarr/commit/e39baa0bf5f93321ac7810d0edd123403ce175c9)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* Emby playlists marked public are now visible to every Emby user instead of only the configured account ([bd710f2](https://github.com/DialmasterOrg/Youtarr/commit/bd710f208dc5050778a579688afb0cce27041725)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* Playlists now generate .m3u files with relative paths, as a fallback for players without native playlist sync ([97074d4](https://github.com/DialmasterOrg/Youtarr/commit/97074d45c8875126140e16435bffadfa2e888795))
* Internal: added a single entry point for the new media server sync modules ([2b0a47b](https://github.com/DialmasterOrg/Youtarr/commit/2b0a47bd85087534a77ec07bdddfa8d251e53acf))
* Internal: added the shared interface that all media server adapters implement ([17cd0ee](https://github.com/DialmasterOrg/Youtarr/commit/17cd0ee9b4456f8c510dab82e725a43e3332c937))
* Playlists can now sync natively to Emby through its REST API ([9818505](https://github.com/DialmasterOrg/Youtarr/commit/98185053247489ef1037a89ef8f65f828b1c943f))
* Playlists can now sync natively to Jellyfin through its REST API ([785b2e2](https://github.com/DialmasterOrg/Youtarr/commit/785b2e2cf7bbfe9cb782cea468b7e7f2299f1134))
* Internal: added the orchestrator that decides which media servers each playlist syncs to and records per-server sync state ([9f07399](https://github.com/DialmasterOrg/Youtarr/commit/9f0739981cb416651ca7a988c988d48384d48675))
* Playlists can now sync natively to Plex through its REST API ([b5a4d28](https://github.com/DialmasterOrg/Youtarr/commit/b5a4d285e08f4a5e3f27d69527cf8e1f603f3dda))
* Internal: added the registry that detects which media servers are configured for playlist sync ([ca1ba9e](https://github.com/DialmasterOrg/Youtarr/commit/ca1ba9e41bb376d326a1408a711de753cf551999))
* Internal: added the Playlist database model ([99d058d](https://github.com/DialmasterOrg/Youtarr/commit/99d058de4e240b1b2bf425ebb130806cafccc014))
* Internal: added the database model that tracks each playlist's per-server sync state ([98fd51b](https://github.com/DialmasterOrg/Youtarr/commit/98fd51b1716e2bc86f18e80c91201e3c80fe0863))
* Internal: added the database model that tracks the videos in each playlist ([4c750ed](https://github.com/DialmasterOrg/Youtarr/commit/4c750edf5c7ebfa621ba155d6d546771b956827d))
* Internal: wired the playlist models and their associations into the app ([9cc092b](https://github.com/DialmasterOrg/Youtarr/commit/9cc092b4c000e199e82eaae97d668833402d2890))
* Playlist titles, uploaders, and video lists are now fetched from YouTube via yt-dlp ([d5b4228](https://github.com/DialmasterOrg/Youtarr/commit/d5b4228ba432fea59a5f093a2d6bfb5f8cbf53c1))
* Playlists have an auto-download toggle on the detail page and an indicator in the subscriptions list; new playlists start with auto-download off, making it opt-in ([331dad5](https://github.com/DialmasterOrg/Youtarr/commit/331dad5e9f486237dd8e1866c8a91cbd99be331d)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* The playlist settings dialog now covers subfolder, resolution, audio format, and rating, using the same dropdowns as channel and manual downloads ([d992574](https://github.com/DialmasterOrg/Youtarr/commit/d992574d6fa5453a8acab6c1e6658b44a513dafb)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* The Playlists tab has a "How playlists work" help guide covering subscriptions, download paths, auto-download, .m3u files, and per-server sync caveats ([b8ec821](https://github.com/DialmasterOrg/Youtarr/commit/b8ec8214b1a5bea6762bfedf501cdecb6040f788)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* Playlist downloads can now override download settings at download time; settings resolve per video, with override beating channel, then playlist, then global defaults ([e84e8e5](https://github.com/DialmasterOrg/Youtarr/commit/e84e8e54cc96e1641ef49843bdcf4232ce4b19a3)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* The playlist page has per-video checkboxes and a "Download Selected" action alongside download-all; the selection survives a failed download ([f88437c](https://github.com/DialmasterOrg/Youtarr/commit/f88437c3fa1f4436f11c33c0c116dfe5ce208682)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* Playlist videos now list newest-first with a sort dropdown, and more videos load automatically as you scroll instead of stopping at the first 50 ([a37a5b1](https://github.com/DialmasterOrg/Youtarr/commit/a37a5b1cbd3714563d64487f8eea92d98f6d6349)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* The playlist page header is organized into Library & Downloads and Media Server Sync groups with inline help, and the bulk download button now reads "Download N new" so you can see how many videos are actually new before confirming ([29fd4b9](https://github.com/DialmasterOrg/Youtarr/commit/29fd4b9802c2926c21a6a9e10477bc4c79b9c790)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* Added the playlist detail page and the Jellyfin and Emby settings sections, and renamed the Channels page to Channels & Playlists (old /channels links redirect) ([ef5eb86](https://github.com/DialmasterOrg/Youtarr/commit/ef5eb8669c048ecaaaae653a58fac57bd2f115fd))
* Plex playlist visibility is now a scope selector (admin, unclaimed server, or a specific user), and changing scope cleans up playlists stranded under the old scope instead of duplicating them ([835df1d](https://github.com/DialmasterOrg/Youtarr/commit/835df1d026834d502c129e634dc3c9bd1f39eda9)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* An advanced setting lets Plex playlists be created under a different account or anonymous session, fixing playlists that never appeared in Plex Web on unclaimed servers with unauthenticated LAN access ([bb516d4](https://github.com/DialmasterOrg/Youtarr/commit/bb516d4aa782e19b6d41d0cceb73b18ee3caf1e7))
* Internal: added the /api/mediaservers routes that back the connection test and user lookup in Settings ([c8070fb](https://github.com/DialmasterOrg/Youtarr/commit/c8070fb06f12e132d43b19d830f9e272447f9464))
* Internal: added the /api/playlists routes for subscribing to and managing playlists ([453b46f](https://github.com/DialmasterOrg/Youtarr/commit/453b46f1b9547c53182d6a69dc0a17f4c7ab6d0d))
* A new API endpoint queues a download of every not-yet-downloaded video in a playlist ([ecb2e0d](https://github.com/DialmasterOrg/Youtarr/commit/ecb2e0d55fb81b9dc7d4bc07707a1f239f1a6b4a))
* Internal: wired the new playlist and media server routes into the server ([7db92f8](https://github.com/DialmasterOrg/Youtarr/commit/7db92f8b80ae9bb95cb44ae90cb4ba95d6c065a4))
* Channel and playlist pages have a back button that returns to Channels & Playlists with the matching tab selected ([e66c938](https://github.com/DialmasterOrg/Youtarr/commit/e66c93874a37c2336d4a68307e401785523db0eb)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* The Channels & Playlists page now shows only the add controls for the current tab, and the redundant "All" tab is gone ([e3ac30f](https://github.com/DialmasterOrg/Youtarr/commit/e3ac30f84deb71f36ceaed538cf4c93989dbe826)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)


### Bug Fixes

* Fixed a crash when starting playlist downloads ([db3982e](https://github.com/DialmasterOrg/Youtarr/commit/db3982e760586e4eb2ecf5bdf6eb07b61f7180f1))
* When a run downloads both channel and playlist videos, the end-of-run summary and notification now report the combined total instead of only the last job's videos ([3813bf2](https://github.com/DialmasterOrg/Youtarr/commit/3813bf2aba0a4f96621cce72a9f0aac4cab7fa9f)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* The download dialog no longer presents the global resolution as if it applied to every channel; quality resolves per channel or playlist with the global setting as fallback, and the dialog now says so ([964a8c8](https://github.com/DialmasterOrg/Youtarr/commit/964a8c850243cedcf86ba1199b7c4405e55e56ef)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* Playlist sync now matches files correctly when Plex runs on Windows and Youtarr runs on Linux, or the other way around ([c9fa3a6](https://github.com/DialmasterOrg/Youtarr/commit/c9fa3a68c09671e623cf94b7c4549bf423804fef))
* Fixed Emby playlist creation, which failed with a server error because Emby's API expects a different request format than Jellyfin's; a failed first sync also no longer blocks every later attempt ([ab5c6b5](https://github.com/DialmasterOrg/Youtarr/commit/ab5c6b57d1a8c19b4f59f192929c698059bb6c2d))
* Jellyfin and Emby playlist updates now delete and recreate the playlist, working around a server-side bug that rejects removing items ([bddf01c](https://github.com/DialmasterOrg/Youtarr/commit/bddf01c26070f5f4a94b81fcfa561e44764d76bc))
* Playlist sync now finds downloaded videos on the media server even when Youtarr and the server see the media folder at different paths ([bf1348b](https://github.com/DialmasterOrg/Youtarr/commit/bf1348b0aa789f8133e20161407de5616aabb4ec))
* Playlist sync now recognizes Plex configured with the classic IP and port fields, not just a full URL ([e5ef1b9](https://github.com/DialmasterOrg/Youtarr/commit/e5ef1b97be9a2fe45d6d72b1c9cb04a055eddc5c))
* Subscribing to a playlist no longer fails its first sync; Youtarr waits until at least one video is downloaded before creating the server playlist ([350dadd](https://github.com/DialmasterOrg/Youtarr/commit/350daddb93a1e74b83744b03608fea19aef69de2))
* If a synced playlist was deleted on the media server, the next sync recreates it instead of failing every time ([eae455a](https://github.com/DialmasterOrg/Youtarr/commit/eae455ad9a4068c069f4e7407e3e0f26f0cd8cee))
* Fixed an error on the first playlist download when a video's channel wasn't tracked yet ([acbcfdf](https://github.com/DialmasterOrg/Youtarr/commit/acbcfdffea64577299e7e1ae0febdc94288c4075))
* Videos downloaded through playlists now go to your configured default subfolder instead of the root of the media directory, where media servers often can't see them ([209ae02](https://github.com/DialmasterOrg/Youtarr/commit/209ae024e182677066f94c9a6409f86cd078e9dc))
* Re-adding a previously removed channel now restores it with its old settings; before, re-adding looked like a no-op and imports flagged the channel as already subscribed ([297ec55](https://github.com/DialmasterOrg/Youtarr/commit/297ec5500055ff05b6282655cef9aa3b20d99529)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* Playlist videos that YouTube lists without channel information now get their channel filled in after download instead of staying unattributed ([dc86dbe](https://github.com/DialmasterOrg/Youtarr/commit/dc86dbedb98ec6b912a8164d67b6b13bb0dc5bdb)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* Channel videos no longer show invented published dates: real dates show as-is, approximate dates are marked with "~", and unknown dates show "Pending"; a migration backfills accurate dates for already-downloaded videos ([34ee615](https://github.com/DialmasterOrg/Youtarr/commit/34ee615783fbdb8993e49ffd121640fe89d6566e))
* Subscription import summaries no longer show all zeros when the import finishes ([19c6f92](https://github.com/DialmasterOrg/Youtarr/commit/19c6f92d8cad32701cacd3116ee083a675ff4835)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* Newly subscribed channels now download into your configured default subfolder instead of the root of the media directory ([f9dc4e5](https://github.com/DialmasterOrg/Youtarr/commit/f9dc4e573a1dd0c1df77dafc2a3dcf1271acc7d6)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* Manual and playlist downloads no longer finish as "Complete with Warnings" when the only output was harmless yt-dlp notices ([86a54db](https://github.com/DialmasterOrg/Youtarr/commit/86a54db61409295ec3ca5a5afcad369c80305c27)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* Private and members-only videos no longer show up in playlists as bare video IDs or get queued for downloads that can only fail; they drop out of the list automatically ([b2828f2](https://github.com/DialmasterOrg/Youtarr/commit/b2828f29c836c38c4484a79c44fb167b1077bd4c)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* Re-downloading deleted videos now works from the playlist page and video modal: the dialog warns about previously downloaded videos, pre-checks re-download, and no longer silently skips them; custom settings only override the values you actually change ([8397911](https://github.com/DialmasterOrg/Youtarr/commit/8397911f7e11f0ab8d9ea48bcf4eacffccdb32ff)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* Videos from VEVO and auto-generated "Topic" channels now download into the subscribed channel's folder with its quality and rating settings, instead of being routed by the uploader listed in the video's metadata ([525ade5](https://github.com/DialmasterOrg/Youtarr/commit/525ade5758a70ba9e8929109bf728793772338ab)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* Fixed the Jellyfin/Emby "Test Connection" and user lookup, which always failed because the request used the wrong field names ([98d4c0e](https://github.com/DialmasterOrg/Youtarr/commit/98d4c0ea666e1327420aa7da6975162e0895ea18)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* An unreachable media server now stops that server's sync with one concise warning, instead of retrying every video and logging errors that included the API token ([2c91fb7](https://github.com/DialmasterOrg/Youtarr/commit/2c91fb74b34cdf7de60bbda224f9b1a7aa6d139d)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* Updated the navigation dropdown labels to match the new Channels & Playlists naming ([1f59dc1](https://github.com/DialmasterOrg/Youtarr/commit/1f59dc19ff5fdf8bdc95499da9aed19d5d8945ba))
* Jellyfin and Emby no longer import the generated .m3u files as duplicate playlists; the playlists folder now carries an ".ignore" marker their library scanners honor ([9b180f9](https://github.com/DialmasterOrg/Youtarr/commit/9b180f90596ac012023ca5ef48f0dd1ed37a04ad)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* Media server sync is more resilient: requests time out after 30 seconds instead of hanging, concurrent syncs of the same playlist no longer race and create duplicates, and manual sync runs in the background instead of holding the request open ([041008c](https://github.com/DialmasterOrg/Youtarr/commit/041008cbb6dec4c636efbc149ea4057561d443b7)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)


### Documentation

* Added a troubleshooting guide for reverse proxies that don't forward WebSocket connections, which left the Activity page showing no progress during downloads ([3e9d217](https://github.com/DialmasterOrg/Youtarr/commit/3e9d2178c87edcb150b33b98a2a55bde84ca9d24))
* Documented playlist support across the usage guide, README, and the Plex, Jellyfin, and Emby guides ([acae0fb](https://github.com/DialmasterOrg/Youtarr/commit/acae0fb95f57623d8ffa324e8fc812a6acb5f6fe)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* Documented that Plex shows playlists shared from another account under the "Media" sidebar source, not the recipient's Playlists section ([73c6cd3](https://github.com/DialmasterOrg/Youtarr/commit/73c6cd3802056b89a7682cfa80ed21afd5f10e00)), closes [#144](https://github.com/DialmasterOrg/Youtarr/issues/144)
* update CHANGELOG for v1.70.0 [skip ci] ([f193ffd](https://github.com/DialmasterOrg/Youtarr/commit/f193ffd55344803b68a91f0de3faf2c443420752))


### Code Refactoring

* The anonymous Plex playlist mode now uses an explicit "UNCLAIMED_SERVER" value instead of easy-to-confuse empty-string handling ([e49cb8b](https://github.com/DialmasterOrg/Youtarr/commit/e49cb8bc556f5f44c14dec91f087182290341555))
* Internal cleanup of the download executor, with hardening so a failed download can no longer leave a job stuck "In Progress" and stall the queue ([708bf11](https://github.com/DialmasterOrg/Youtarr/commit/708bf114d73bc9a57ac26aad386ba1a1b5a98313)), closes [#645](https://github.com/DialmasterOrg/Youtarr/issues/645)
* Internal cleanup: split the 1500-line download executor into focused modules, with no intended behavior changes ([af70884](https://github.com/DialmasterOrg/Youtarr/commit/af708845eefddd58ca9a18f98cb7a725b0f8496c)), closes [#645](https://github.com/DialmasterOrg/Youtarr/issues/645)

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.70.0...v1.71.0

## [v1.70.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.70.0) - 2026-05-30

### Features

* Channels terminated by YouTube are now detected and flagged in the UI, and their scheduled downloads stop instead of silently failing every run; the flag clears automatically if the channel comes back ([04fb599](https://github.com/DialmasterOrg/Youtarr/commit/04fb599037b641bebddcd1a8aa16dedf199b2c2c)), closes [#621](https://github.com/DialmasterOrg/Youtarr/issues/621)


### Documentation

* update CHANGELOG for v1.69.2 [skip ci] ([6265702](https://github.com/DialmasterOrg/Youtarr/commit/626570272fe212951774423d0fb66bd2e28e20fc))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.69.2...v1.70.0

## [v1.69.2](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.69.2) - 2026-05-15

### Documentation

* update CHANGELOG for v1.69.1 [skip ci] ([4594e27](https://github.com/DialmasterOrg/Youtarr/commit/4594e27a4b073c7c7a4c163ab10aec8c38f2292c))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.69.1...v1.69.2

## [v1.69.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.69.1) - 2026-05-13

### Bug Fixes

* stop Settings crash on missing config field ([a891836](https://github.com/DialmasterOrg/Youtarr/commit/a891836248b506319890a7c14f99cbffd8613b8f)), closes [#611](https://github.com/DialmasterOrg/Youtarr/issues/611)


### Documentation

* update CHANGELOG for v1.69.0 [skip ci] ([244c571](https://github.com/DialmasterOrg/Youtarr/commit/244c5716bc654aa7c2bc7f5679ed51687cae1d91))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.69.0...v1.69.1

## [v1.69.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.69.0) - 2026-05-11

### Features

* add customizable video filename template ([8e1600a](https://github.com/DialmasterOrg/Youtarr/commit/8e1600a2d96d3db04849e9e05af5e25ea9a945aa)), closes [#369](https://github.com/DialmasterOrg/Youtarr/issues/369)
* add manual rescan and recognize more formats ([851e593](https://github.com/DialmasterOrg/Youtarr/commit/851e593106f5a6c3804495b848f43867866cc9fb))
* **config:** render filename preview via yt-dlp ([24aad30](https://github.com/DialmasterOrg/Youtarr/commit/24aad30c5c89fff2817f03f22b7ce75a7f3a5bdd)), closes [#369](https://github.com/DialmasterOrg/Youtarr/issues/369)


### Bug Fixes

* reduce bind-mount mariadb corruption risk ([9ce4ef7](https://github.com/DialmasterOrg/Youtarr/commit/9ce4ef7609ef4686d157bc5b2dc1e4aefe69f975))
* **deps:** bump axios to clear high-sev advisory ([6f01c15](https://github.com/DialmasterOrg/Youtarr/commit/6f01c154e572e7d9dd276d22dc91803827ab9a26))
* **migrate:** preserve source db collation ([f6c0664](https://github.com/DialmasterOrg/Youtarr/commit/f6c066413c45ea3fcc56d9ba93a595b6d4f880cb)), closes [#598](https://github.com/DialmasterOrg/Youtarr/issues/598)
* **setup:** replace localhost gate with one-time token ([4e1b423](https://github.com/DialmasterOrg/Youtarr/commit/4e1b423f0cf988355ab4280ed6eecc4a520a8755)), closes [#431](https://github.com/DialmasterOrg/Youtarr/issues/431)
* restore members-only video detection ([e0ed879](https://github.com/DialmasterOrg/Youtarr/commit/e0ed8798bdeafebce3ceb7030f2b2df5f4cf043d)), closes [yt-dlp/yt-dlp#16665](https://github.com/yt-dlp/yt-dlp/issues/16665)
* stop clobbering channelvideo publishedAt on empty refresh ([1af2022](https://github.com/DialmasterOrg/Youtarr/commit/1af2022fe551178904e1aa73979dd1c8034b100a)), closes [#608](https://github.com/DialmasterOrg/Youtarr/issues/608)


### Documentation

* update CHANGELOG for v1.68.0 [skip ci] ([99e7f6b](https://github.com/DialmasterOrg/Youtarr/commit/99e7f6b0c2ff37c2f6005167fb572389232e11da))
* **unraid:** expand mariadb setup guidance ([38a0e1a](https://github.com/DialmasterOrg/Youtarr/commit/38a0e1a297625cc1ccccbf8a726d2564abc30b0c))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.68.0...v1.69.0

## [v1.68.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.68.0) - 2026-04-29

### Features

* add nightly yt-dlp auto-update ([1402505](https://github.com/DialmasterOrg/Youtarr/commit/1402505e6bb32ffca3a021e80d1b4f73520b3b1e))
* add yt-dlp ip family, rate limit, custom args ([228ee4e](https://github.com/DialmasterOrg/Youtarr/commit/228ee4e0dd06151eba01b006077676d3bb82321d)), closes [#527](https://github.com/DialmasterOrg/Youtarr/issues/527) [#529](https://github.com/DialmasterOrg/Youtarr/issues/529) [#535](https://github.com/DialmasterOrg/Youtarr/issues/535)
* expand youtube api coverage to all tabs ([4063f61](https://github.com/DialmasterOrg/Youtarr/commit/4063f618a52fbaeb570c2ac27a89461bdd490442))
* harden youtube data api integration ([f285feb](https://github.com/DialmasterOrg/Youtarr/commit/f285feba68ad2e03a45de2ea53269053e77059d8))
* support optional YouTube Data API v3 key with yt-dlp fallback ([2a3ef33](https://github.com/DialmasterOrg/Youtarr/commit/2a3ef338dbca6866b0d1c17ae97c17a8b48c81b2))
* **auth:** lower username minimum to 1 char ([02996ce](https://github.com/DialmasterOrg/Youtarr/commit/02996ce86dcfb75592ce4121f850457f3a2ef18b)), closes [#581](https://github.com/DialmasterOrg/Youtarr/issues/581)
* **find-videos:** add filter and bulk download ([e69a01d](https://github.com/DialmasterOrg/Youtarr/commit/e69a01d845ec086511137023862b8ca1102072d3))


### Bug Fixes

* **downloads:** persist successful videos when some fail ([ad3e2c1](https://github.com/DialmasterOrg/Youtarr/commit/ad3e2c18152db0f6dfb91e2677c8e8af96c9ebae))
* **downloads:** tolerate expected yt-dlp skips ([7b8f90a](https://github.com/DialmasterOrg/Youtarr/commit/7b8f90abec5b88fabd36d9acfb04d74474ce6816))
* **videos:** handle ENOTEMPTY on SMB delete ([1e5c701](https://github.com/DialmasterOrg/Youtarr/commit/1e5c70168b7934ff7518cac7276cf9394d00d568)), closes [#370](https://github.com/DialmasterOrg/Youtarr/issues/370)


### Documentation

* update CHANGELOG for v1.67.0 [skip ci] ([4a4e4f2](https://github.com/DialmasterOrg/Youtarr/commit/4a4e4f258c6394722106593363a28d106bd1993a))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.67.0...v1.68.0

## [v1.67.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.67.0) - 2026-04-24

### Features

* add downloaded filter chip to video lists ([f63432d](https://github.com/DialmasterOrg/Youtarr/commit/f63432de2b78e3ded2a446e0f9c9a6ce439d2cb7))
* add Missing and Ignored video filters ([9e01949](https://github.com/DialmasterOrg/Youtarr/commit/9e01949c2e1db80577aab3c943c40c5f471eba10))
* add per-page selector to library and extract shared pagination bar ([551651c](https://github.com/DialmasterOrg/Youtarr/commit/551651c4ef5f3d3f6fb414aa4ca97a0ca42a31ba))
* let protected/missing/ignored chips filter in either direction ([420a556](https://github.com/DialmasterOrg/Youtarr/commit/420a55668710a51c50e2ecad16e8b27ee84db681))
* redesign library page with table and grid views ([fdbb30d](https://github.com/DialmasterOrg/Youtarr/commit/fdbb30d324151858aff9b74fd43f79e11823d065))
* show downloaded date on channel page video views ([a189b2d](https://github.com/DialmasterOrg/Youtarr/commit/a189b2dbd877808288374644aa7aa40e39920ac8))
* show pagination controls at top and bottom of video lists ([e473ec0](https://github.com/DialmasterOrg/Youtarr/commit/e473ec08f8aea93f9871e411d1c216c68db69f3f))
* show thumbnails and missing indicators in download history ([8561611](https://github.com/DialmasterOrg/Youtarr/commit/8561611141445e2d8b090670069d690d3107ff49))
* unify channel and library video lists with shared VideoList ([7149db4](https://github.com/DialmasterOrg/Youtarr/commit/7149db4bacb68b102ab938324f83c8413dd4ddb0))
* unify pagination and inline loading on lists ([d78469b](https://github.com/DialmasterOrg/Youtarr/commit/d78469bd7ba354d36855f123137b47898180115e))


### Bug Fixes

* address code review on video list selection and route tests ([c9d4519](https://github.com/DialmasterOrg/Youtarr/commit/c9d45197d2d5dd05a2781d93384d6a448877c54c))
* pin delete icon right on mobile grid and restore thumbnail clicks for missing videos ([d27d42a](https://github.com/DialmasterOrg/Youtarr/commit/d27d42aee0e00fe403ae9c10738cc1ee65018ab1))
* return 404 instead of 500 for unsubscribed channel settings ([e81b61b](https://github.com/DialmasterOrg/Youtarr/commit/e81b61bc07ac6d19a0fe4a503a8bc44607a59691))
* set group-writable umask and protect config.json secrets ([d0c04b8](https://github.com/DialmasterOrg/Youtarr/commit/d0c04b8e5b886f95b82af2ecf8fc85eeee056b09))
* use native date picker and clarify "published" in video date filters ([28e8e04](https://github.com/DialmasterOrg/Youtarr/commit/28e8e0485a888234cb1b526bd2cdc63afbf4efa6))


### Continuous Integration

* gate pr on claude verdict, not infra errors ([2a81dad](https://github.com/DialmasterOrg/Youtarr/commit/2a81dade577cdfa9a2bf99ff1e0180cc2d251b8a))


### Code Refactoring

* extract shared video list chips, filters, and pagination hook ([02003e5](https://github.com/DialmasterOrg/Youtarr/commit/02003e5cf3254576e181700981fa9b17187f6744))


### Tests

* cover shared VideoList filter panel, toolbar, and selection pill ([ebf6c74](https://github.com/DialmasterOrg/Youtarr/commit/ebf6c74d82ba33493e7c779068b484af0ddfc53b))


### Documentation

* add component extraction, placement, and test authoring rules ([7bcfd86](https://github.com/DialmasterOrg/Youtarr/commit/7bcfd86317d2b550c3ab74fba079a823d198b694))
* expand comparison doc to cover Pinchflat and Tube Archivist ([59cf253](https://github.com/DialmasterOrg/Youtarr/commit/59cf25326216db619f7bdea8604af10496969fbc))
* update CHANGELOG for v1.66.4 [skip ci] ([a4dd486](https://github.com/DialmasterOrg/Youtarr/commit/a4dd486894f993434b8c733fa82fda292518475b))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.66.4...v1.67.0

## [v1.66.4](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.66.4) - 2026-04-20

### Bug Fixes

* restore download progress bar fill ([94ba9e0](https://github.com/DialmasterOrg/Youtarr/commit/94ba9e02e191e3ede55b31838b8a9c1a5293cd17))


### Documentation

* update CHANGELOG for v1.66.3 [skip ci] ([68e6029](https://github.com/DialmasterOrg/Youtarr/commit/68e602923d0c250f16bea6f241b635b183c2217f))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.66.3...v1.66.4

## [v1.66.3](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.66.3) - 2026-04-20

### Bug Fixes

* download true 1440p/2160p with VP9/AV1 remuxed into MP4 ([#534](https://github.com/DialmasterOrg/Youtarr/issues/534)) ([a5bab33](https://github.com/DialmasterOrg/Youtarr/commit/a5bab3317b7a1d71df6ed400c22ea7366aa18798))
* restore update available notification banner ([c391795](https://github.com/DialmasterOrg/Youtarr/commit/c39179551cbd7c17449c3c463bc0002d0976e75b))


### Documentation

* update CHANGELOG for v1.66.2 [skip ci] ([0cffcbf](https://github.com/DialmasterOrg/Youtarr/commit/0cffcbf54bf65c32376b850532bf331dbdda7ffa))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.66.2...v1.66.3

## [v1.66.2](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.66.2) - 2026-04-19

### Bug Fixes

* **websocket:** memoize context value to prevent render loop ([6b68082](https://github.com/DialmasterOrg/Youtarr/commit/6b68082648853fbc09d42429f5d536daab9c158e))


### Documentation

* backfill v1.66.0 payload into v1.66.1 CHANGELOG [skip ci] ([118f5ec](https://github.com/DialmasterOrg/Youtarr/commit/118f5ec9de449dfb1a8e0ef56f049ea16e6911e5))
* update CHANGELOG for v1.66.1 [skip ci] ([1281f17](https://github.com/DialmasterOrg/Youtarr/commit/1281f17184c77d546c99a3cb2e8e8d72eae4f16c))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.66.1...v1.66.2

## [v1.66.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.66.1) - 2026-04-19

### Features

* **client:** add token-first tailwind baseline and storybook setup ([6aa9ec6](https://github.com/DialmasterOrg/Youtarr/commit/6aa9ec6105c4a3e967f0a727538ef0b81e1c49ed))
* **client:** port origin/main 4-theme engine and appearance controls ([6258283](https://github.com/DialmasterOrg/Youtarr/commit/625828370e8ec094f542f06f5152599cc92db5f7))
* add new theme tokens and styles for overlays, authentication surfaces, and navigation ([fd3ca94](https://github.com/DialmasterOrg/Youtarr/commit/fd3ca94d34efa33107cf6773a2ec79296b5a8715))
* add PageControls component for pagination functionality and update NavSidebar styles ([4787a97](https://github.com/DialmasterOrg/Youtarr/commit/4787a978cbc1276dd843f2f94ea2a02c830634fa))
* add PageControls component for pagination functionality and update NavSidebar styles ([1bd9b44](https://github.com/DialmasterOrg/Youtarr/commit/1bd9b448cba86b6aef9127100534d47e85d39db6))
* Enhance mobile navigation and action bar functionality ([93930fe](https://github.com/DialmasterOrg/Youtarr/commit/93930fe7dc11ea2c259494f28e74afd5964252d0))
* enhance Plex integration UI and improve snackbar styling ([fa62032](https://github.com/DialmasterOrg/Youtarr/commit/fa6203253f73a0ce25e5d6c26611b4f80b04987b))
* enhance UI components and theme management ([96f7b1b](https://github.com/DialmasterOrg/Youtarr/commit/96f7b1b2ddcf25c9ec7e34a89ee202a0c2240f9e))
* Integrate recent features and depedency PR's ([f5dc949](https://github.com/DialmasterOrg/Youtarr/commit/f5dc949ad031c11dc856c17c3d4bec6979b1da65))
* Integrated Claude Code Review Feedback (for the most part) ([34278e0](https://github.com/DialmasterOrg/Youtarr/commit/34278e0ffe0ce2ba4d4d8bc5d5e5aa41ef602c94))
* Refactor layout of URL input and bulk import button for improved responsiveness ([a5cf734](https://github.com/DialmasterOrg/Youtarr/commit/a5cf73480c09f7e98d8e938f323432222a70e21a))
* theme migration - playful/linear/neumorphic/flat themes, dark mode, layout refactor ([1588c25](https://github.com/DialmasterOrg/Youtarr/commit/1588c25a4db3ed9f01489d2634232159762a9a8e))
* **ui:** add Radix+Tailwind primitives, wire success/warning/info semantic tokens ([8a7bd21](https://github.com/DialmasterOrg/Youtarr/commit/8a7bd219c622e67c35250137948846a3c8786144))
* enhance ChannelVideosHeader with action menu for bulk operations ([e72b285](https://github.com/DialmasterOrg/Youtarr/commit/e72b28500e60c124f70a3d67bead57df11790796))
* Enhance theme integration with new themed chip styles and responsive adjustments ([5b07821](https://github.com/DialmasterOrg/Youtarr/commit/5b0782126fab7996188a5c802c9d45ac815b96d7))
* migrate Storybook configuration to TypeScript and enhance layout components with new stories and tests ([fe83842](https://github.com/DialmasterOrg/Youtarr/commit/fe8384242bcadb3a1901ab6f690ccda012d0f0fe))
* Refactor theme handling and background decorations ([884412c](https://github.com/DialmasterOrg/Youtarr/commit/884412cff8f970faf62a78e5f63caf51b2121c60))
* Update navigation logic and improve UI components for better user experience ([0b442f9](https://github.com/DialmasterOrg/Youtarr/commit/0b442f9e47b49b75f23d6b20a20b7ad3cbd3177d))
* Update UI components for improved theme handling and loading states ([2834c60](https://github.com/DialmasterOrg/Youtarr/commit/2834c60945d540825020dcd26f4840457057d010))
* **downloads:** improve Manual Download chip layout and bulk import UX ([45566c1](https://github.com/DialmasterOrg/Youtarr/commit/45566c19d713d070dcdc37d3db9790a11ab4f27b))
* **find-videos:** add table/list view toggle and enrich results for modal ([b1cef12](https://github.com/DialmasterOrg/Youtarr/commit/b1cef1242eed364c3f48b1d23f2236cbc2aba944))
* **videos:** add Find on YouTube search page ([26c6c73](https://github.com/DialmasterOrg/Youtarr/commit/26c6c734e0cb2b47eac133d3aa4eff074376c6fc))


### Bug Fixes

* **release:** pass changelog through env vars, not ${{ }} text substitution ([6da1269](https://github.com/DialmasterOrg/Youtarr/commit/6da12693625f51b32c00b8e9e6fb352424473e37))
* **release:** remove empty template braces from shell comment ([5dec3ed](https://github.com/DialmasterOrg/Youtarr/commit/5dec3ed855475f58c6fd7793ab34b1b175b127b5))
* a lot of visual cleanup of theme alignment ([c14ba66](https://github.com/DialmasterOrg/Youtarr/commit/c14ba66fdcc34ebdcecaa7907091c01d2361a8aa))
* add data-testid attributes for improved testability in UI components ([da0aa81](https://github.com/DialmasterOrg/Youtarr/commit/da0aa81443e0ce128f046e6ded68483864ce3af7))
* add Tabs component tests and enhance Dialog component with context support ([cbb4a3b](https://github.com/DialmasterOrg/Youtarr/commit/cbb4a3bc5b1c7866f4d0332c02d48bce2100e260))
* Adjust NavHeader and NavSidebar styles for improved layout and responsiveness ([8f07637](https://github.com/DialmasterOrg/Youtarr/commit/8f076371652fda04fd60422a4af73998db1d774a))
* channel page infinite-scroll races and thumbnail modal click ([fe755e6](https://github.com/DialmasterOrg/Youtarr/commit/fe755e6ccbeff3a25980331081362220dd9185e4))
* Complete UI/UX improvements - mobile responsive tweaks and accessibility enhancements ([ffb2d19](https://github.com/DialmasterOrg/Youtarr/commit/ffb2d196063fc6a4ba6df7b3e5f130cb93b052de))
* keep pagination visible and show skeleton on channel page change ([d7ac86c](https://github.com/DialmasterOrg/Youtarr/commit/d7ac86cdec0c82a2dd8c258b053b2b68b7144e48))
* resolve videos red overlay, settings links, playful sidebar layout, drawer height, nav button routing, text weight, and per-theme animations ([041d99a](https://github.com/DialmasterOrg/Youtarr/commit/041d99a166b49f3dcb4f72637b6d62cf6a35ed70))
* restore /settings/plex token and clean up subfolder mappings layout ([618feed](https://github.com/DialmasterOrg/Youtarr/commit/618feedd8be6153a4adc151338b66abb9fd441c0))
* Still working through build/test errors after theme refactor. ([1ce745d](https://github.com/DialmasterOrg/Youtarr/commit/1ce745db48457d4fb083e018e01ccb2ac9b623af))
* Test and linting error cleanup ([924646e](https://github.com/DialmasterOrg/Youtarr/commit/924646e58997109dc481455e5cec183d06e2035a))
* Update dependencies in package-lock.json for improved stability and performance ([a176875](https://github.com/DialmasterOrg/Youtarr/commit/a176875d5db4e6f22c839e04c237f98a5422538a))
* Update playful theme styles and improve mobile responsiveness ([d81aac1](https://github.com/DialmasterOrg/Youtarr/commit/d81aac19346b1fcd942f36380774b9915194c1eb))
* update routing in DownloadManager, adjust sidebar navigation, and refine video box styles ([2e58cc6](https://github.com/DialmasterOrg/Youtarr/commit/2e58cc61394734f92670d15159156fcad06f7d53))
* Update test selectors and styles for DownloadSettingsDialog, NavHeader, and overlay behavior ([df64853](https://github.com/DialmasterOrg/Youtarr/commit/df64853f4dc2479cc6f0dd99e5c26da643c44210))
* update video status handling and UI components ([36f6467](https://github.com/DialmasterOrg/Youtarr/commit/36f64671274467c83769473f3c5221831e7d38bb))
* update workflow and text field styles for improved functionality and clarity ([001ece9](https://github.com/DialmasterOrg/Youtarr/commit/001ece9498b03ea254b119453a9f079c0b23cbfd))
* Working through updating the tests for components after theme refactor ([993013e](https://github.com/DialmasterOrg/Youtarr/commit/993013e3af9d8389189738a24dfee4ee36bc4580))
* **channels:** lift floating Save button above mobile bottom nav ([f790459](https://github.com/DialmasterOrg/Youtarr/commit/f790459f134322f16c07e61d915026cd06e20d7f))
* **channels:** persist auto-download tabs and tighten settings dialog ([8d04506](https://github.com/DialmasterOrg/Youtarr/commit/8d045067ff76bea8d72f0bf005b5a2104d07793b))
* **channels:** remove excess bottom padding on mobile ChannelVideos ([45b367d](https://github.com/DialmasterOrg/Youtarr/commit/45b367d9ec69077eb42f98cfaa1a07b8de227ee3))
* **channels:** restore download icon on auto-download chips ([dd3ab3f](https://github.com/DialmasterOrg/Youtarr/commit/dd3ab3faa9dfe94b01be6ccbfe0ed25d4398cd2b))
* **downloads:** hide first-video thumbnail and channel caption on mobile multi-video cards ([8c09c32](https://github.com/DialmasterOrg/Youtarr/commit/8c09c3274c8636884163b6d70e844a8e5e6eb85c))
* **downloads:** open VideoModal from history, clean up mobile layout ([f052e3e](https://github.com/DialmasterOrg/Youtarr/commit/f052e3e993f7dba512686401274024b273601b36))
* **downloads:** redirect to activity page after starting a download ([2a22409](https://github.com/DialmasterOrg/Youtarr/commit/2a22409b72a3c7a8751ec4698df2586363d299b9))
* **downloads:** refresh job video data from DB before serving /runningjobs ([83bc2d6](https://github.com/DialmasterOrg/Youtarr/commit/83bc2d6309c04b77f2b5a0525fd3f538e0223671))
* **downloads:** show "Multiple (N)" title in mobile history for multi-video jobs ([3e85adb](https://github.com/DialmasterOrg/Youtarr/commit/3e85adb5b078c30725e3791aa441402f62735419))
* **settings:** align Stall Detection Window field with sibling selects ([3f72471](https://github.com/DialmasterOrg/Youtarr/commit/3f72471c8e3ad34a182d8dbb7bef7d7e24654272))
* **settings:** keep history side effects out of setState updater ([50b1c2a](https://github.com/DialmasterOrg/Youtarr/commit/50b1c2a71f4b7af291f1c6f283f9178d23b5039e))
* **settings:** restore yt-dlp UI and tighten unsaved-changes flow ([24e4d23](https://github.com/DialmasterOrg/Youtarr/commit/24e4d235d61c49b5fcf16308bee9bfcb00e8c401))
* **settings:** tighten layout and alignment in Core Settings page ([ed6c010](https://github.com/DialmasterOrg/Youtarr/commit/ed6c0105a9cbc9da354ccf689cf72788a5d8ab63))
* **ui:** align settings icon with title text in DownloadSettingsDialog ([20ed515](https://github.com/DialmasterOrg/Youtarr/commit/20ed515d0360415cdc1ddc339ed4fec24cb58c71))
* **ui:** clamp Popover position within viewport ([5234394](https://github.com/DialmasterOrg/Youtarr/commit/523439441209cf3c5bf8f116e820297d42ff2f00))
* **ui:** enlarge mobile VideoModal back button and align with title ([8bd26d6](https://github.com/DialmasterOrg/Youtarr/commit/8bd26d6564a2c2b6219bab6fa08e830f1e63c954))
* **ui:** keep bottom snackbars above mobile nav ([9c0be35](https://github.com/DialmasterOrg/Youtarr/commit/9c0be3544e330785a6ccaf9326346640e3704a48))
* **ui:** rewrite Channel Display Guide for accuracy and layout ([6f6e248](https://github.com/DialmasterOrg/Youtarr/commit/6f6e248806a222745b7f5c23842ebc79db93ae98))
* **ui:** show placeholder and rename Rating label on ChannelPage ([c578735](https://github.com/DialmasterOrg/Youtarr/commit/c578735cea7c9d46b67d3f2e0d452e7a3542f29b))
* **ui:** silence Radix DialogTitle and orphan label a11y warnings ([5889bfa](https://github.com/DialmasterOrg/Youtarr/commit/5889bfac96bfc524e8d815a315a0f60e500da989))
* **videos:** align header and fit mobile pagination ([7628010](https://github.com/DialmasterOrg/Youtarr/commit/762801049b2dd380f24299e54ecb67b01cfff846))
* **videos:** smoother pagination transitions ([ce7b2e9](https://github.com/DialmasterOrg/Youtarr/commit/ce7b2e9fe5fd8c88f0a8e92a7b6343db9eecf014))
* **videos:** unblock backend tests and address PR review ([eca44a1](https://github.com/DialmasterOrg/Youtarr/commit/eca44a1b52dfd0075c333a39c96dbc24285b42ca))


### Styles

* **find-videos:** widen search input on desktop and make Search button look like a button ([b6fc83f](https://github.com/DialmasterOrg/Youtarr/commit/b6fc83f650fbb1c264e0419d82b9ef87ad769f00))


### Tests

* unblock CI lint and restore lost coverage ([1ee835e](https://github.com/DialmasterOrg/Youtarr/commit/1ee835e1ee6b5d08fd40e7a26d902b68cbefe5bb))
* **frontend:** add coverage for hooks, VideoModal, and post-refactor components ([0f7267c](https://github.com/DialmasterOrg/Youtarr/commit/0f7267cf4b5e36d22b6d42f57a4a07dab2344136))


### Documentation

* Add pinchflat comparison [skip ci] ([ab7978e](https://github.com/DialmasterOrg/Youtarr/commit/ab7978eab79dc1aea1713fc97cc0b60009df5ff3))
* refresh CLAUDE.md for Tailwind/Radix retheme ([e701f7b](https://github.com/DialmasterOrg/Youtarr/commit/e701f7b25b5019148d271807213e75d0dce96398))
* restructure README Quick Start and move dev builds to DEVELOPMENT.md ([5474aa9](https://github.com/DialmasterOrg/Youtarr/commit/5474aa935c9f58d0aa44afc81fd9fd0195368f5e))
* update CHANGELOG for v1.65.0 [skip ci] ([88fb5d5](https://github.com/DialmasterOrg/Youtarr/commit/88fb5d582962dcd91fe9874c6794cc4ff2ac17e4))


### Code Refactoring

* enhance test coverage and improve component accessibility ([a25f785](https://github.com/DialmasterOrg/Youtarr/commit/a25f785a45211865b62d6a6149ed821bf0c2cbee))
* remove neumorphic theme and related styles; update NavSidebar and RatingBadge components ([3d3321c](https://github.com/DialmasterOrg/Youtarr/commit/3d3321c57572afb8dbdc93cb5c78a29c939cf893))
* replace any types in ui primitives with narrower types ([9a9d41f](https://github.com/DialmasterOrg/Youtarr/commit/9a9d41f2b7b09e1dcca16d0471165f56f6ac0d3a))
* split NavHeader into chrome, actions, and top-nav items ([37300e7](https://github.com/DialmasterOrg/Youtarr/commit/37300e7dfca939b6ebca00fdd4cfc3c744577052))
* split NavSidebar into orchestrator, desktop, mobile, and drawer content ([480dcb2](https://github.com/DialmasterOrg/Youtarr/commit/480dcb29cf84561b2427bf8269e83fd26bdacadf))
* split ui/layout.tsx into focused primitive files ([f90ca99](https://github.com/DialmasterOrg/Youtarr/commit/f90ca9910280419b64d7f98c0a215e1a3379c617))
* **nav:** rename Subscriptions to Imports and clarify Channels sub-item ([470fb8b](https://github.com/DialmasterOrg/Youtarr/commit/470fb8b9b539e2186201fa86c1a8318e47ae3e14))
* **ui:** drop silent sx prop from non-honoring wrappers ([e2f7c72](https://github.com/DialmasterOrg/Youtarr/commit/e2f7c727b162f30cce025b2e2c50666534be7970))
* **video-search:** export error classes directly on module.exports ([b2473a5](https://github.com/DialmasterOrg/Youtarr/commit/b2473a5b4332f066627e25cc7e30e700dfdb725b))
* **videos:** address PR review nits on Find on YouTube ([e09393d](https://github.com/DialmasterOrg/Youtarr/commit/e09393d7c9f37aeef056ac37e9b31be75d85e388))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.65.0...v1.66.1

## [v1.65.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.65.0) - 2026-04-13

### Features

* **api:** add PATCH /api/videos/:id/protected endpoint ([#505](https://github.com/DialmasterOrg/Youtarr/issues/505)) ([ad2c493](https://github.com/DialmasterOrg/Youtarr/commit/ad2c493cb845a125a41aa7f6a2d0d60c14af881e))
* **backend:** add setVideoProtection method to videosModule ([#505](https://github.com/DialmasterOrg/Youtarr/issues/505)) ([2a499ec](https://github.com/DialmasterOrg/Youtarr/commit/2a499eca005873cb58d9570bc7b4bf85c40f354c))
* **backend:** exclude protected videos from auto-deletion ([#505](https://github.com/DialmasterOrg/Youtarr/issues/505)) ([cc617aa](https://github.com/DialmasterOrg/Youtarr/commit/cc617aa9d5e235a666719178c36f81a8cf5345a8))
* **channels:** add manual tab override with yt-dlp redetect ([89fb2ec](https://github.com/DialmasterOrg/Youtarr/commit/89fb2ec6c9c30f0a7f3e5f29ce7e44f82010a0ac))
* **channels:** add selectable page size for channel videos ([#288](https://github.com/DialmasterOrg/Youtarr/issues/288)) ([8c4007a](https://github.com/DialmasterOrg/Youtarr/commit/8c4007a50d3b9822862974ee0457b9565621a1f9))
* **db:** add protected column to Videos table ([#505](https://github.com/DialmasterOrg/Youtarr/issues/505)) ([c9f7009](https://github.com/DialmasterOrg/Youtarr/commit/c9f7009d48f9eb2048da2bd07c7f35967297438a))
* **frontend:** add useVideoProtection shared hook ([#505](https://github.com/DialmasterOrg/Youtarr/issues/505)) ([7c87eb8](https://github.com/DialmasterOrg/Youtarr/commit/7c87eb877a34ca995d5242bae683827dac08f9b1))
* **plex:** add per-subfolder library mapping to plexModule ([5dbccea](https://github.com/DialmasterOrg/Youtarr/commit/5dbccea42e09b46297b7809e2ad85bdaab0ae46d)), closes [#310](https://github.com/DialmasterOrg/Youtarr/issues/310)
* **plex:** add PlexSubfolderMappings UI component ([80619cb](https://github.com/DialmasterOrg/Youtarr/commit/80619cb36f4bed3b3575eaa98502475e9351636e))
* **plex:** wire subfolder-aware refresh into download and channel settings ([a82afb8](https://github.com/DialmasterOrg/Youtarr/commit/a82afb8f536d3535a24a134d08b328adb725e3ed))
* **types:** add protected field to VideoData and ChannelVideo ([#505](https://github.com/DialmasterOrg/Youtarr/issues/505)) ([88ef370](https://github.com/DialmasterOrg/Youtarr/commit/88ef37068f29beaa55a7daa2c907fffadc8c5421))
* **ui:** add protected filter chip to ChannelPage ([#505](https://github.com/DialmasterOrg/Youtarr/issues/505)) ([55d00c0](https://github.com/DialmasterOrg/Youtarr/commit/55d00c02820c1046cef3b85234c71c03287c73c7))
* **ui:** add shield icon and protected filter to VideosPage ([#505](https://github.com/DialmasterOrg/Youtarr/issues/505)) ([4c4194e](https://github.com/DialmasterOrg/Youtarr/commit/4c4194ecc24595836007f47807b9805aecde64ac))
* **ui:** add shield icon to VideoCard ([#505](https://github.com/DialmasterOrg/Youtarr/issues/505)) ([fa40cbe](https://github.com/DialmasterOrg/Youtarr/commit/fa40cbe13505e3b24170e9685e940fc1af622f4c))
* **ui:** add shield icon to VideoListItem and VideoTableView ([#505](https://github.com/DialmasterOrg/Youtarr/issues/505)) ([079007e](https://github.com/DialmasterOrg/Youtarr/commit/079007e14f0d7e8ad63dd945a775b137c3a5d7d5))
* **ui:** wire up video protection toggle in ChannelVideos ([#505](https://github.com/DialmasterOrg/Youtarr/issues/505)) ([e9792c1](https://github.com/DialmasterOrg/Youtarr/commit/e9792c13dedd9b19dfa59b9f53558aa8b542cd97))
* **videos:** add video modal with detail view and streaming ([#522](https://github.com/DialmasterOrg/Youtarr/issues/522)) ([58290cb](https://github.com/DialmasterOrg/Youtarr/commit/58290cb5036a4504201c7e3c075c18b79fcb4f18))
* **videos:** polish video modal UI/UX ([0339f85](https://github.com/DialmasterOrg/Youtarr/commit/0339f8524ea32e4a68e621d009a16df08aec4985))


### Bug Fixes

* **db:** correct helpers require path in migration ([#505](https://github.com/DialmasterOrg/Youtarr/issues/505)) ([4411e25](https://github.com/DialmasterOrg/Youtarr/commit/4411e25d72ae85919738ecd7c2d8ac2ddaed1ae3))
* **ui:** improve protected filter chip placement on VideosPage ([#505](https://github.com/DialmasterOrg/Youtarr/issues/505)) ([85f8c19](https://github.com/DialmasterOrg/Youtarr/commit/85f8c192dec5e4afb82c0517b7c19d8b06c7f790))
* address PR review - table handler, error leak, server-side filter ([#505](https://github.com/DialmasterOrg/Youtarr/issues/505)) ([fb4f311](https://github.com/DialmasterOrg/Youtarr/commit/fb4f3114a37eb4ff1d73ba32aa5991b98703f8d6))
* guard shield on removed videos, clean up redundant check and loading state ([#505](https://github.com/DialmasterOrg/Youtarr/issues/505)) ([a53b046](https://github.com/DialmasterOrg/Youtarr/commit/a53b0469dfed8bc7973f5e77dabfde0be62e7c13))
* **plex:** normalize subfolder sentinels before Plex library refresh ([83cc231](https://github.com/DialmasterOrg/Youtarr/commit/83cc231d87be52b70f9137882c26c2a38e294fa3))
* address PR review feedback for plex subfolder mappings ([9fbcd6c](https://github.com/DialmasterOrg/Youtarr/commit/9fbcd6c08f9076fc6a8dd12e2bd543f543e51405))
* **deps:** patch critical axios and vite vulnerabilities ([671a936](https://github.com/DialmasterOrg/Youtarr/commit/671a936c0a37e62101035f23e9ef2160c895b360))
* **plex:** subfolder mappings honor per-channel and default subfolders ([aed5f6b](https://github.com/DialmasterOrg/Youtarr/commit/aed5f6bc287a345539d7f095952251c7bc3cc4a3))
* **plex:** use Promise.allSettled in refreshLibrariesForSubfolders ([fc69cf8](https://github.com/DialmasterOrg/Youtarr/commit/fc69cf838f2ac5e222e6e03cb92e53c9f213ddfc))
* **scripts:** reset-server-data also clears dev and arm db volumes ([7bc28a5](https://github.com/DialmasterOrg/Youtarr/commit/7bc28a529ea616763a891177416a749510f9aa4a))
* **videos:** address PR review feedback on video modal ([3a74331](https://github.com/DialmasterOrg/Youtarr/commit/3a743314c59911bf6d52ff217d1dadcbacbbdebc))
* **videos:** video modal behaved poorly for members-only videos ([777fc99](https://github.com/DialmasterOrg/Youtarr/commit/777fc9989b77f7eb7b55c6e95a53a22ce54fbbeb))
* **videos:** video modal download flow was broken and metadata displayed incorrectly ([67efb46](https://github.com/DialmasterOrg/Youtarr/commit/67efb46256cb9ca6d532f44880a2cfae3eb4a3a9))
* **videos:** video player info tooltip was not reachable on mobile ([0c29fc5](https://github.com/DialmasterOrg/Youtarr/commit/0c29fc546aaf01070202a6bad2481638a3ab3de2))


### Code Refactoring

* **plex:** cache library list and decompose display rendering ([cc66880](https://github.com/DialmasterOrg/Youtarr/commit/cc668801a9372dcb0d3b8ecb4182a79d096bbd91))
* **ui:** extract ProtectionShieldButton shared component ([#505](https://github.com/DialmasterOrg/Youtarr/issues/505)) ([79faba1](https://github.com/DialmasterOrg/Youtarr/commit/79faba121ce7803ba40ec2d817d614d68a1ea279))


### Tests

* **plex:** add PlexSubfolderMappings component tests ([243f1bf](https://github.com/DialmasterOrg/Youtarr/commit/243f1bfeaea9e994440797b383c1000ab352f41e))
* **plex:** add tests for per-subfolder library refresh methods ([dfd7f19](https://github.com/DialmasterOrg/Youtarr/commit/dfd7f1903e98b0a8ca3a4b586092a7916506df69))


### Documentation

* add plexSubfolderLibraryMappings configuration documentation ([fad0ed8](https://github.com/DialmasterOrg/Youtarr/commit/fad0ed8651fbc1c1828ee5f09a30d8f0937a0bfa))
* Add warnings about external DB restarts ([131b2e4](https://github.com/DialmasterOrg/Youtarr/commit/131b2e4233f3c1466f7d6df6468d6a3c0f3c9822))
* document video detail modal and in-app playback ([270fadf](https://github.com/DialmasterOrg/Youtarr/commit/270fadf2adec97c51a1e40a75b8872637088efc5))
* refine project guidelines and dev workflow documentation ([1d51772](https://github.com/DialmasterOrg/Youtarr/commit/1d5177273b3d6f789d6e9777d15b846df0b44778))
* update CHANGELOG for v1.64.0 [skip ci] ([9f3cb9e](https://github.com/DialmasterOrg/Youtarr/commit/9f3cb9e394160775b30494710a70f5c7fe3067c7))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.64.0...v1.65.0

## [v1.64.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.64.0) - 2026-04-08

### Features

* add dateadded element to NFO output ([#444](https://github.com/DialmasterOrg/Youtarr/issues/444)) ([7ae6487](https://github.com/DialmasterOrg/Youtarr/commit/7ae6487a7ad64fdce382ee33006e8d705a4b2b09))
* add formatDateAdded method to NfoGenerator ([#444](https://github.com/DialmasterOrg/Youtarr/issues/444)) ([ea7eefd](https://github.com/DialmasterOrg/Youtarr/commit/ea7eefd8b2c9861869359388d6780dd580fc7c3d))
* **channels:** add optional initialSettings param to upsertChannel for new rows ([01b7b0d](https://github.com/DialmasterOrg/Youtarr/commit/01b7b0dec2450fa95005bbcfbd3f1f3fc25deb54))
* **subscriptions:** add constants and concurrency limiter for import module ([595e577](https://github.com/DialmasterOrg/Youtarr/commit/595e577dedc4f0534130281352b50bb47deb1624))
* **subscriptions:** add import job runner with concurrency, cancellation, belt-and-suspenders dedup ([04964f4](https://github.com/DialmasterOrg/Youtarr/commit/04964f47b798e1ce15aacf7185068f416622db10))
* **subscriptions:** add og:image thumbnail enricher with concurrency cap ([4481172](https://github.com/DialmasterOrg/Youtarr/commit/4481172c8dcb262113c914422441d7b152aaee21))
* **subscriptions:** add one-time cookies yt-dlp fetcher with temp file isolation ([a12f552](https://github.com/DialmasterOrg/Youtarr/commit/a12f552606c5dcace9c0130c91c8bfced899a7fc))
* **subscriptions:** add ReviewTable, MobileCard, BulkActionsBar, RowSettingsPopover/Sheet ([cb8f267](https://github.com/DialmasterOrg/Youtarr/commit/cb8f26782c8e3a04689c3ae1e435faf7cd171ae5))
* **subscriptions:** add settings chips to mobile import cards ([d1a7e5d](https://github.com/DialmasterOrg/Youtarr/commit/d1a7e5d04a48cb70857b00538bf4682307047f8e))
* **subscriptions:** add subfolder, quality, and rating chips to import table rows ([502c013](https://github.com/DialmasterOrg/Youtarr/commit/502c013ce4aaad308db9424a2ce0ab7d73b1c502))
* **subscriptions:** add subscription import API routes ([b61df39](https://github.com/DialmasterOrg/Youtarr/commit/b61df391511210065d5ca52d9b304517650e3271))
* **subscriptions:** add SubscriptionImportModule singleton with preview and import orchestration ([99aedd8](https://github.com/DialmasterOrg/Youtarr/commit/99aedd8b008964c38c6130afb56dec7dacb8a947))
* **subscriptions:** add Takeout CSV parser with quoted field and BOM support ([9be7221](https://github.com/DialmasterOrg/Youtarr/commit/9be722178e9e06b444557c1ded32b920d6857662))
* **subscriptions:** add types, useActiveImport hook, ActiveImportBanner, import page skeleton, and route ([a72048b](https://github.com/DialmasterOrg/Youtarr/commit/a72048b2f6996af8e8915a3baa2b70bee39c22f4))
* **subscriptions:** add useImportFlow state machine, SourcePicker, ChannelThumbnail, DisclaimerBanner ([2929439](https://github.com/DialmasterOrg/Youtarr/commit/292943992e93a52d50bbb277882ee701fb1b3259))
* **subscriptions:** add yt-dlp error classifier for friendly user messages ([4b21d27](https://github.com/DialmasterOrg/Youtarr/commit/4b21d27e9f8973996fab018dcc2daa6a6f074860))
* **subscriptions:** fetch subfolders and config in import page ([2b0a08b](https://github.com/DialmasterOrg/Youtarr/commit/2b0a08bcf5fc875679847918ebdaa569d8331d88))
* **subscriptions:** migrate jobs.output to MEDIUMTEXT for import results ([47763c2](https://github.com/DialmasterOrg/Youtarr/commit/47763c2301180cf90cab5a1788a62800f7f5aa95))
* **subscriptions:** replace subfolder text field with SubfolderAutocomplete in mobile sheet ([1465453](https://github.com/DialmasterOrg/Youtarr/commit/1465453d10efc18ce0feb1494a63fd846413f02a))
* **subscriptions:** replace subfolder text field with SubfolderAutocomplete in popover ([8769597](https://github.com/DialmasterOrg/Youtarr/commit/87695975bb334402ec3ca05d774f15a831a88ecf))
* **subscriptions:** sort imported channels alphabetically in preview ([a57b6be](https://github.com/DialmasterOrg/Youtarr/commit/a57b6be538af3939e6a2fb757a90338c5e0ddee2))
* **subscriptions:** thread subfolder and config props through review table ([c7c4e46](https://github.com/DialmasterOrg/Youtarr/commit/c7c4e46af937facce9d4dcbb8cbb0502cf16e213))
* **subscriptions:** wire subscription import routes and module init ([34a4452](https://github.com/DialmasterOrg/Youtarr/commit/34a4452d0327e9e591cda6618cc4e9d233ce18f0))


### Bug Fixes

* add backend tests to pre-commit hook and fix cronJobs test mock ([a92325f](https://github.com/DialmasterOrg/Youtarr/commit/a92325f8f80c3e67fa08221e89417a41990b2dc2))
* make orphan directory scan resilient to per-subfolder errors ([be17371](https://github.com/DialmasterOrg/Youtarr/commit/be17371d7cd6c33244ac898f188a059806425abc))
* proactively clean up orphan empty channel directories ([#443](https://github.com/DialmasterOrg/Youtarr/issues/443)) ([ddd7c4a](https://github.com/DialmasterOrg/Youtarr/commit/ddd7c4a75fef99fdffd58419aa2ab20e25543762))
* **channels:** pass initialSettings through getChannelInfo to upsertChannel ([713bf88](https://github.com/DialmasterOrg/Youtarr/commit/713bf88ebbe82d3813a6c660b789549b9bfd68f0))
* **downloads:** filter out Import Subscriptions jobs from download history ([b641bb1](https://github.com/DialmasterOrg/Youtarr/commit/b641bb1e4506a5476e9e4305242d46687db51ce6))
* **subscriptions:** address code review findings for import banner and settings ([2878fd5](https://github.com/DialmasterOrg/Youtarr/commit/2878fd5276e1c13e36beb55408c1290ed8b31ce2))
* **subscriptions:** address multiple import settings and display issues ([9764046](https://github.com/DialmasterOrg/Youtarr/commit/976404614f178d9ee64f41439bf7e76da90b80ff))
* **subscriptions:** default imported channels to global default subfolder ([7abdb24](https://github.com/DialmasterOrg/Youtarr/commit/7abdb24ed9dd97dae34a04b893631c0b995bb86f))
* **subscriptions:** fix settings mapping, job persistence, and code review findings ([ab3680b](https://github.com/DialmasterOrg/Youtarr/commit/ab3680bd4ee193546f359855fe27b1471e3f298d))
* **subscriptions:** resolve integration issues from manual testing ([91ee35e](https://github.com/DialmasterOrg/Youtarr/commit/91ee35eb4342d9264079cc2683c908d170356403))


### Styles

* **subscriptions:** move import statement to top of file ([bd9c64d](https://github.com/DialmasterOrg/Youtarr/commit/bd9c64d294e0a87efb20f1f00bb3e4554a1c89e0))


### Documentation

* add subscription import documentation to usage guide, troubleshooting, and CLAUDE.md ([06c3354](https://github.com/DialmasterOrg/Youtarr/commit/06c33546a1884597e938d598abba627b715a13c1))
* update CHANGELOG for v1.63.0 [skip ci] ([b087e43](https://github.com/DialmasterOrg/Youtarr/commit/b087e43eb667cd673345fa1e6cab181008c52cac))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.63.0...v1.64.0

## [v1.63.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.63.0) - 2026-04-04

### Features

* add notifications for automatically removed videos ([062fee6](https://github.com/DialmasterOrg/Youtarr/commit/062fee6dacc7e748d747d7f6ca4003b4c6d844ab)), closes [#218](https://github.com/DialmasterOrg/Youtarr/issues/218)


### Bug Fixes

* show actual total deleted count in auto-removal notification truncation ([17df3ac](https://github.com/DialmasterOrg/Youtarr/commit/17df3acfd40f4edda03a9bdcff8686f5bcabadd5))
* tighten Claude review workflow permissions and expand CLAUDE.md ([ccbe8ac](https://github.com/DialmasterOrg/Youtarr/commit/ccbe8aca5d5b4fb985e6c027721040226745679d))


### Documentation

* update CHANGELOG for v1.62.0 [skip ci] ([d763ba5](https://github.com/DialmasterOrg/Youtarr/commit/d763ba51e25f356fc7f4ca4d4a25f6d038c632ae))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.62.0...v1.63.0

## [v1.62.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.62.0) - 2026-04-03

### Features

* announce production releases in Discord ([03a5f0e](https://github.com/DialmasterOrg/Youtarr/commit/03a5f0e81f5d8ab228932be3f767b1dd9bf9927e))


### Bug Fixes

* remove dependabot and patch lodash vulnerability ([86a6e93](https://github.com/DialmasterOrg/Youtarr/commit/86a6e9354d24aeb1577d73579a3f5157007e09e5))


### Documentation

* update CHANGELOG for v1.61.1 [skip ci] ([994cc95](https://github.com/DialmasterOrg/Youtarr/commit/994cc95785acbb5ae0edf9b663607dc5fcbe6c5d))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.61.1...v1.62.0

## [v1.61.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.61.1) - 2026-04-03

### Bug Fixes

* patch high-severity dependency vulns ([0841f8b](https://github.com/DialmasterOrg/Youtarr/commit/0841f8beae12b5f09dd6b8b531985f58eec4cb19))


### Documentation

* update CHANGELOG for v1.61.0 [skip ci] ([f96fcae](https://github.com/DialmasterOrg/Youtarr/commit/f96fcaeb7342fb80271a66d97af9772836f306db))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.61.0...v1.61.1

## [v1.61.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.61.0) - 2026-03-21

### Features

* add bulk import video downloads ([#327](https://github.com/DialmasterOrg/Youtarr/issues/327)) ([1875cc7](https://github.com/DialmasterOrg/Youtarr/commit/1875cc7c8d7d72eef48c16946aba863562e08ffa))
* auto-clean empty channel directories ([#443](https://github.com/DialmasterOrg/Youtarr/issues/443)) ([26f16d8](https://github.com/DialmasterOrg/Youtarr/commit/26f16d8bc5f9209f565d9904389f832bb05a9b7e))


### Bug Fixes

* yt-dlp update failure when run as non-root user ([#451](https://github.com/DialmasterOrg/Youtarr/issues/451)) ([45021fa](https://github.com/DialmasterOrg/Youtarr/commit/45021fae9b0b0af6db8a67c5a45dc3b2669de1b6))


### Documentation

* update CHANGELOG for v1.60.1 [skip ci] ([1c57705](https://github.com/DialmasterOrg/Youtarr/commit/1c577053d91f64e2e5e535a74c5638e0e5fb7ae4))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.60.1...v1.61.0

## [v1.60.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.60.1) - 2026-03-05

### Documentation

* update CHANGELOG for v1.60.0 [skip ci] ([a43e9a1](https://github.com/DialmasterOrg/Youtarr/commit/a43e9a1356e9723647cc0dd0a1c07661d4aa8985))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.60.0...v1.60.1

## [v1.60.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.60.0) - 2026-03-02

### Features

* **client:** migrate Storybook config and parity play coverage ([6bb59e6](https://github.com/DialmasterOrg/Youtarr/commit/6bb59e698a65a8ea5fa7316a518b2b1c63217883))
* add Storybook test job to CI workflow ([a22959e](https://github.com/DialmasterOrg/Youtarr/commit/a22959e3f3b38626d5a68d02538514c4508d362f))
* channel flat file structure option ([#258](https://github.com/DialmasterOrg/Youtarr/issues/258)) ([86dd6c6](https://github.com/DialmasterOrg/Youtarr/commit/86dd6c63180b6c9ee862b2425219868c33f83273))
* enhance Storybook integration with caching, add MSW handlers, and improve test accessibility ([4a9b020](https://github.com/DialmasterOrg/Youtarr/commit/4a9b02078b2ffe3a8d4e22be745964135c5d6c18))
* enhance Storybook integration with CI and update documentation ([2bf81e3](https://github.com/DialmasterOrg/Youtarr/commit/2bf81e35b91b468899d2e59250dfa8478ec0dde2))
* update CI workflow for Storybook validation and simplify related scripts ([50d7f9a](https://github.com/DialmasterOrg/Youtarr/commit/50d7f9a7c7405859b608768bc4bee138baf1d8e8))


### Bug Fixes

* add 15s timeout to HTTP thumbnail download to prevent long hangs ([#405](https://github.com/DialmasterOrg/Youtarr/issues/405)) ([80eb2f1](https://github.com/DialmasterOrg/Youtarr/commit/80eb2f13ef873cc3ead863c81f7b1436f2547cde))
* address code review for flat file feat ([#442](https://github.com/DialmasterOrg/Youtarr/issues/442)) ([426334c](https://github.com/DialmasterOrg/Youtarr/commit/426334cfb38c68749a64c7258ed090f3c0caee9b))
* address issues raised during review/testing ([c2408fc](https://github.com/DialmasterOrg/Youtarr/commit/c2408fc476b3188de11c2b9c0014e1211a8fd90c))
* Addressed nested router issue and filled gap in storybook testing ([43f1220](https://github.com/DialmasterOrg/Youtarr/commit/43f1220f25ba8a0ff665e3e3792bc380a87a3d0f))
* correct import path for DEFAULT_CONFIG in MSW handlers ([0120489](https://github.com/DialmasterOrg/Youtarr/commit/012048918ec9fe9b2aca1d88489252dfc0ed5e4a))
* resolve CI lint failure ([0cc17ba](https://github.com/DialmasterOrg/Youtarr/commit/0cc17ba665d9878206f430c4eda46c2d69e23dd3))
* stale NFS mounts ([#434](https://github.com/DialmasterOrg/Youtarr/issues/434)) ([cd9a334](https://github.com/DialmasterOrg/Youtarr/commit/cd9a334884f3cbe06b4872faacbce38c5fd54b04))
* Storybook failing to load/update docs ([8f28929](https://github.com/DialmasterOrg/Youtarr/commit/8f28929d91b0dbd690aa7c69417c80e432f7655e))
* Storybook MemoryRouter story issues ([7014f8e](https://github.com/DialmasterOrg/Youtarr/commit/7014f8e5e063494bd26cd8f2e8003ebcd9ddd40e))


### Documentation

* update CHANGELOG for v1.59.0 [skip ci] ([4752a38](https://github.com/DialmasterOrg/Youtarr/commit/4752a3888fd3f7d70c9e64042a57bef0d46390e4))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.59.0...v1.60.0

## [v1.59.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.59.0) - 2026-02-16

### Features

* add default_rating handling in settings and channel mapping ([cec6610](https://github.com/DialmasterOrg/Youtarr/commit/cec661079a74356e445f88fa1e1b95060005ba19))
* add Vite environment variables and enhance location mocking utilities for tests ([a4e52de](https://github.com/DialmasterOrg/Youtarr/commit/a4e52de6d05eed3ae3940b2c85b225a3c2d4c28f))
* enhance testing setup with window.location mock and aligned endpoint calls with upstream-dev ([a364a44](https://github.com/DialmasterOrg/Youtarr/commit/a364a44eca9b9104689961e6d1deb7e919b80a7a))
* enhance URL validation to support sync/async handlers and improve error handling ([d5d9cdc](https://github.com/DialmasterOrg/Youtarr/commit/d5d9cdcef625cbdd98776e9bacd8818279c9eaa5))
* implement age limit mapping and validation for content ratings ([1b0a8fa](https://github.com/DialmasterOrg/Youtarr/commit/1b0a8fa17516bea1ba9fda875c3f4c7f5d153798))
* Implement content rating system across various components ([349322d](https://github.com/DialmasterOrg/Youtarr/commit/349322d65e761c5fb4749e413063b1d23d183d28))
* implement locationUtils for robust window.location mocking in tests and refactor components to use it ([86c0a1b](https://github.com/DialmasterOrg/Youtarr/commit/86c0a1bd49729cc8639966277d68e6ccca3fda3b))
* implement safe JSON parsing for fetch responses and remove unused location mock ([9500926](https://github.com/DialmasterOrg/Youtarr/commit/950092680396981806bf16f2c47634296d9a47aa))
* migrate client to Vite, update dependencies, and refactor tests ([cf0f67c](https://github.com/DialmasterOrg/Youtarr/commit/cf0f67cc7dcdb9b4cc50715ca97a7a2a07fe0052))
* Pull content rating feature from full-stack and updated existing testing. ([c679d17](https://github.com/DialmasterOrg/Youtarr/commit/c679d173964c1456365ca24c0f0093c14cde8046))
* update cache control settings across API calls and static assets ([7c9842b](https://github.com/DialmasterOrg/Youtarr/commit/7c9842b4db9b23af214adf593b926ef5a89870b5))
* update video rating handling to support null values and normalize ratings in API ([d40de38](https://github.com/DialmasterOrg/Youtarr/commit/d40de38dca5c54ac898fde604dd79fb01922a760))


### Bug Fixes

* **#426:** use configurable tmp path ([8edefdf](https://github.com/DialmasterOrg/Youtarr/commit/8edefdf8b87c4d4fabf0bc59714be26ddd3996ca)), closes [#426](https://github.com/DialmasterOrg/Youtarr/issues/426)
* **ci:** Claude Code gh workflow [skip ci] ([e103335](https://github.com/DialmasterOrg/Youtarr/commit/e1033355554c8b7dc060313eedd637567b7b9292))
* **ci:** Claude Code gh workflow [skip ci] ([3ab9525](https://github.com/DialmasterOrg/Youtarr/commit/3ab9525f228a5dd196b75f789446105b2fc4ea66))
* **ci:** grant gh CLI permissions to Claude Code workflow [skip ci] ([2ff9f19](https://github.com/DialmasterOrg/Youtarr/commit/2ff9f19babc38f7b7499d5a94fb303ab6f061506))
* **ci:** grant gh CLI permissions to Claude Code workflow [skip ci] ([60f903c](https://github.com/DialmasterOrg/Youtarr/commit/60f903c50a845d3a1becdd570abd4d79e64b0fdb))
* Improve content rating reliability and Plex metadata embedding ([29ac65d](https://github.com/DialmasterOrg/Youtarr/commit/29ac65d4ca5dff622b393f0f8ef40131aeb5e412))
* update import paths for locationUtils in multiple components and tests ([c97b740](https://github.com/DialmasterOrg/Youtarr/commit/c97b74092486cbe8898b0148664a47d7c4a51cfa))
* **ci:** Claude Code gh workflow [skip ci] ([af6cf50](https://github.com/DialmasterOrg/Youtarr/commit/af6cf505214076a988165fbba5913a041f50d589))
* **ci:** Claude Code gh workflow [skip ci] ([42d6816](https://github.com/DialmasterOrg/Youtarr/commit/42d68160f9f2f7c820ece5cdd14f8937474f7332))
* **ci:** Claude Code gh workflow [skip ci] ([c23a3bc](https://github.com/DialmasterOrg/Youtarr/commit/c23a3bc6382d102d2d4a718d54b17ea8155c983e))
* **ci:** Claude Code gh workflow again [skip ci] ([6b29f5c](https://github.com/DialmasterOrg/Youtarr/commit/6b29f5ce30adea6fe19993e1b268446fbd5b5a7c))
* **ci:** Claude Code gh workflow again [skip ci] ([4d4d73c](https://github.com/DialmasterOrg/Youtarr/commit/4d4d73cf1513116f26ff1fb90123da99ab57b389))
* **ci:** Claude Code gh workflow again [skip ci] ([609d38a](https://github.com/DialmasterOrg/Youtarr/commit/609d38ae43471d11f65dbe5d32a4f7d1cff50ced))
* **ci:** stop Claude running disallowed commands ([d6571fa](https://github.com/DialmasterOrg/Youtarr/commit/d6571fa9962f00961921ebf085ddae2aa0349602))
* **tests:** correct --year in AtomicParsley test ([f826275](https://github.com/DialmasterOrg/Youtarr/commit/f826275e7de04509b8564033c0a8dffe80704eaa))
* **tests:** prevent Jest hanging by mocking tempPathManager ([185ff04](https://github.com/DialmasterOrg/Youtarr/commit/185ff04d3c81c1b524fb70a49088acb1b14b698e))
* Addressed test error and implemented code review suggestions. ([ce2315f](https://github.com/DialmasterOrg/Youtarr/commit/ce2315fd51a6407f2e63a448de8fef1dea6dd4e7))
* Better helper text for content rating setting ([9a26bbb](https://github.com/DialmasterOrg/Youtarr/commit/9a26bbb3ea6c3eb03bff86d85da8fa1792a28221))
* option for original date (year) metadata ([1c8e7d6](https://github.com/DialmasterOrg/Youtarr/commit/1c8e7d665297f06530445cc7dd58a0f89c66073b))
* Update tests to include rating field in VideoTableView and DownloadSettingsDialog ([3745388](https://github.com/DialmasterOrg/Youtarr/commit/3745388ba0f4f6ab636c5e37fa140adb0617bcd3))


### Tests

* include Channel in models mock and set https mock statusCode=200 to fix CI ([e106d14](https://github.com/DialmasterOrg/Youtarr/commit/e106d14bcf55c3f10b314f705eb0ca7bb9896324))


### Code Refactoring

* update TypeScript version and remove unused files ([2d301be](https://github.com/DialmasterOrg/Youtarr/commit/2d301be1c6964ea1aa1c9fb0e357315e9e619a0b))


### Documentation

* document backfill-ratings.js script in USAGE_GUIDE ([79e5c74](https://github.com/DialmasterOrg/Youtarr/commit/79e5c749eb398a341bdc0524810396f8642e8ca4))
* fix Vite dev server port in documentation [skip ci] ([cd49ed9](https://github.com/DialmasterOrg/Youtarr/commit/cd49ed924ef2c36d1249ab4ff7c733f1a8be31a2))
* PR guidelines / expectations CONTRIBUTING.md [skip ci] ([d404bf8](https://github.com/DialmasterOrg/Youtarr/commit/d404bf80ab6476a923cdf64ee24c24669ca6035a))
* PR guidelines / expectations CONTRIBUTING.md [skip ci] ([cce2e81](https://github.com/DialmasterOrg/Youtarr/commit/cce2e8179793091eff7049dba00a2512cf196adf))
* update CHANGELOG for v1.58.0 [skip ci] ([bc52fad](https://github.com/DialmasterOrg/Youtarr/commit/bc52fad6e4ceed59486ab63b21d89cfdbb6ccc65))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.58.0...v1.59.0

## [v1.58.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.58.0) - 2026-01-31

### Features

* add backup and restore scripts ([1efe59f](https://github.com/DialmasterOrg/Youtarr/commit/1efe59fbd4f108470aca28fd89b0f14daf60d0ff))
* add in-app yt-dlp update functionality ([8900fb9](https://github.com/DialmasterOrg/Youtarr/commit/8900fb92122e32a364d5f9e775e4927e1a72f9d2))


### Bug Fixes

* patch form-data security vuln (CVE-2025-7783) ([1830341](https://github.com/DialmasterOrg/Youtarr/commit/1830341ae06edc073f21153d793bbc2a65381605))
* use byte-based truncation for yt-dlp output templates ([#404](https://github.com/DialmasterOrg/Youtarr/issues/404)) ([09a58f9](https://github.com/DialmasterOrg/Youtarr/commit/09a58f97f80510d29d6245c27f0fc0183dd8f0b1))


### Continuous Integration

* add Claude Code review workflow for PRs ([a808618](https://github.com/DialmasterOrg/Youtarr/commit/a8086182e9ee7276e42304df2aa81ff18eda2ec0))
* Claude Code review workflow fix ([cb9a074](https://github.com/DialmasterOrg/Youtarr/commit/cb9a074f64f5b866756856a80bdd552eb08b09a4))


### Documentation

* update CHANGELOG for v1.57.1 [skip ci] ([247f063](https://github.com/DialmasterOrg/Youtarr/commit/247f063682f36f0ba8d8793580a2d33444feeb52))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.57.1...v1.58.0

## [v1.57.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.57.1) - 2026-01-30

### Bug Fixes

* exclude broken android_sdkless player client to prevent 403 errors ([ff60d21](https://github.com/DialmasterOrg/Youtarr/commit/ff60d21d0816f4aed9c48a2c0bb4ff5e38094a48)), closes [#15712](https://github.com/DialmasterOrg/Youtarr/issues/15712)
* Revert previous fix attempt for 403 ([60f7cf5](https://github.com/DialmasterOrg/Youtarr/commit/60f7cf5148d12412ab13d3cbc7e6d04ef6be7820))


### Documentation

* update CHANGELOG for v1.57.0 [skip ci] ([2898ad5](https://github.com/DialmasterOrg/Youtarr/commit/2898ad509546479deb72a7695d5de6e6db366fec))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.57.0...v1.57.1

## [v1.57.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.57.0) - 2026-01-19

### Features

* Channel videos enhancements ([b37f4e1](https://github.com/DialmasterOrg/Youtarr/commit/b37f4e1ea833ff697ecb773155ff734aae6c73f8))
* Channel videos filtering ([dcd3046](https://github.com/DialmasterOrg/Youtarr/commit/dcd30462301d2d01bdace19887ac7f56279489a2))
* **#309:** add support for mp3-only download ([dd57bbc](https://github.com/DialmasterOrg/Youtarr/commit/dd57bbc5c8371d9b82cad1eafaaf4617dac7f67d)), closes [#309](https://github.com/DialmasterOrg/Youtarr/issues/309)


### Bug Fixes

* resolve coverage badges workflow failure ([a87640d](https://github.com/DialmasterOrg/Youtarr/commit/a87640d46764cf83f98c04513984a57102f2014a))


### Documentation

* update CHANGELOG for v1.56.0 [skip ci] ([cee0c56](https://github.com/DialmasterOrg/Youtarr/commit/cee0c56e4b42aa58bdea7bd370747af69d16346e))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.56.0...v1.57.0

## [v1.56.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.56.0) - 2026-01-04

### Features

* add --dev flag to start scripts for bleeding-edge builds ([1d985c7](https://github.com/DialmasterOrg/Youtarr/commit/1d985c7d03a7051576d83b80c244bfab717cfc41))
* add API key auth to verifyToken middleware ([a0ef720](https://github.com/DialmasterOrg/Youtarr/commit/a0ef720989e47055db5e12f619fe838feafbd8b5))
* add API key routes and download endpoint ([c755f86](https://github.com/DialmasterOrg/Youtarr/commit/c755f863afa67ac52457c0235efd88a1cefffe46))
* add apiKeyModule with security features ([850ee7b](https://github.com/DialmasterOrg/Youtarr/commit/850ee7b04727beba47ff53ff600ab3fb9e48a82a))
* add ApiKeys table and model ([2346c40](https://github.com/DialmasterOrg/Youtarr/commit/2346c40d62af366e722070bd353453cba8aa490a))
* add ApiKeysSection component with bookmarklet ([72f54e5](https://github.com/DialmasterOrg/Youtarr/commit/72f54e5010ed11e0cc0cae78c477e361853e7244))
* add download source indicator for API-triggered downloads ([43ca979](https://github.com/DialmasterOrg/Youtarr/commit/43ca979834f37445cedf1bdd75d2c5e4e891e831))
* add endpoint to test individual notification webhooks ([228c3a7](https://github.com/DialmasterOrg/Youtarr/commit/228c3a71130a054946b5631b7b87c99624e6b3d4))
* add individual test buttons and rich formatting toggle for notifications ([1ba61f3](https://github.com/DialmasterOrg/Youtarr/commit/1ba61f3bc10bb58440207ea809efca258e1d8fba))
* always stage to hidden temp directory ([6010ef9](https://github.com/DialmasterOrg/Youtarr/commit/6010ef9a63640bbfec62f6c75b9b75e20322caa0))
* auto-migrate Discord webhooks to Apprise format on upgrade ([b243b2a](https://github.com/DialmasterOrg/Youtarr/commit/b243b2adb403a44ddb636854d1637905482d2a7d))
* **#349:** add changelog page to web UI ([bc8edb3](https://github.com/DialmasterOrg/Youtarr/commit/bc8edb33e0a0f7567f5798ee98b3f39766d6221f)), closes [#349](https://github.com/DialmasterOrg/Youtarr/issues/349)
* **#381:** regex examples in channel title filter ([ac7419d](https://github.com/DialmasterOrg/Youtarr/commit/ac7419d17f94dcf748e75f6ff42e14f727e24fda)), closes [#381](https://github.com/DialmasterOrg/Youtarr/issues/381)
* add logger redaction and rate limiting for API keys ([7f9934d](https://github.com/DialmasterOrg/Youtarr/commit/7f9934d0f05dbebbed9d34e0e6db0daff3f14eec))
* implement dev branch workflow with RC builds ([17b5242](https://github.com/DialmasterOrg/Youtarr/commit/17b5242e2b25e8b09ad466b04e413f6dc6d1f26f)), closes [#378](https://github.com/DialmasterOrg/Youtarr/issues/378)
* integrate ApiKeysSection in Configuration page ([7682998](https://github.com/DialmasterOrg/Youtarr/commit/7682998eaa7ab818356bd3a568da9519b381330a))
* make API keys section collapsible and add swagger docs ([67821f4](https://github.com/DialmasterOrg/Youtarr/commit/67821f4c0893282b0c5a961302e22c45f10eb14e))


### Bug Fixes

* change RC tag format from version-based to dev-rc.<sha> ([4a5dd6a](https://github.com/DialmasterOrg/Youtarr/commit/4a5dd6a9bb469859903dce09af13cf917d204781))
* correct InfoTooltip prop name ([50166ec](https://github.com/DialmasterOrg/Youtarr/commit/50166ecd07454952eedc4470a91e5d7eb549992c))
* filter dev tags from version update notification ([d06963e](https://github.com/DialmasterOrg/Youtarr/commit/d06963e9d02ced682ecca559ca8a400df4a8e240))
* make temp path test platform-agnostic ([c6ffc3c](https://github.com/DialmasterOrg/Youtarr/commit/c6ffc3c95b9207f01d60cdbe978cd04f6305c1dc))
* only log notification success when at least one succeeds ([b26feee](https://github.com/DialmasterOrg/Youtarr/commit/b26feeef73685824cb6a8a0e49cf50779b08e627))
* rate limiter IPv6 validation error ([b556bfa](https://github.com/DialmasterOrg/Youtarr/commit/b556bfafc714876506b3c5b232d13f6457629a55))
* resolve ESLint waitFor multiple assertions errors ([ccb21d7](https://github.com/DialmasterOrg/Youtarr/commit/ccb21d72152bb146740fc23b07d42d66da2e36ca))
* route Slack notifications through Apprise markdown mode ([77a3fda](https://github.com/DialmasterOrg/Youtarr/commit/77a3fda29adbaf85e7af325ca3d632bb4c926a86))
* sync frontend notification service names with backend registry ([aca08f4](https://github.com/DialmasterOrg/Youtarr/commit/aca08f4c9ebd3aadd7e7fd4a586122f675edaa12))
* theme-aware color for dark mode support ([fb7c014](https://github.com/DialmasterOrg/Youtarr/commit/fb7c014ea737986d5ab42c258c2e9ef0df2d3730))
* update notification test to match new success logging format ([74c1394](https://github.com/DialmasterOrg/Youtarr/commit/74c13949a7e3f2126664881436e125a62574343d))


### Performance Improvements

* optimize Dockerfile with multi-stage Apprise build to reduce image size ([b3f6f18](https://github.com/DialmasterOrg/Youtarr/commit/b3f6f181983467978cebc7ab6e23a952f4e4d551))


### Styles

* remove trailing whitespace in notification modules ([93fc3e3](https://github.com/DialmasterOrg/Youtarr/commit/93fc3e30898d0c6020a3bea0bf088c69f198656a))


### Tests

* add comprehensive API key security tests ([f5cb315](https://github.com/DialmasterOrg/Youtarr/commit/f5cb3159e9f69ea13498aaf2e3122db62d8082a4))
* add migration tests and update notification tests ([4e10aea](https://github.com/DialmasterOrg/Youtarr/commit/4e10aead13d4917609b3d2122e88c9a4a524154d))
* fix notification tests for refactored module ([6f7e064](https://github.com/DialmasterOrg/Youtarr/commit/6f7e0646946c3ef6d2893b641aee7894ee45a367))
* make version filter test more flexible ([3637d11](https://github.com/DialmasterOrg/Youtarr/commit/3637d11013417f3937ffecea36271437012606e0))
* update frontend tests for refactored NotificationsSection ([278c9af](https://github.com/DialmasterOrg/Youtarr/commit/278c9afaba1466aa7e536d37544eb93deb2f24ab))


### Code Refactoring

* introduce service registry pattern for notification routing ([99349ba](https://github.com/DialmasterOrg/Youtarr/commit/99349bafecc7fb895ae4cc534d44a42333fbbe47))
* remove unused getApiKey function ([1069361](https://github.com/DialmasterOrg/Youtarr/commit/106936128a6ec7aede4cee40231ece393bad7742))
* remove unused notification formatters and senders ([0ea6efd](https://github.com/DialmasterOrg/Youtarr/commit/0ea6efddcff1fe4d8214c06b95ed841a43acf6a2))
* split notification module into separate formatters and senders ([88007cb](https://github.com/DialmasterOrg/Youtarr/commit/88007cb838ab86c5a62ae47a08b307ba9134ddc6))


### Documentation

* update CHANGELOG for v1.55.0 [skip ci] ([10a9e95](https://github.com/DialmasterOrg/Youtarr/commit/10a9e95fb8d8558e999b8154ec151a4f3f4a1e37))
* update notification configuration documentation ([86b1013](https://github.com/DialmasterOrg/Youtarr/commit/86b10135bbd5c62870903e50f16332873c68abaa))
* **unraid:** add instructions for running as non-root user ([276febc](https://github.com/DialmasterOrg/Youtarr/commit/276febc05f2b097e0baba2c4bb0c404de8d88b7d))
* add API integration guide ([b4b6fa4](https://github.com/DialmasterOrg/Youtarr/commit/b4b6fa4d4172b3a5fe163a7ec04ccf0e5b10967c))
* add API key settings to CONFIG and USAGE_GUIDE ([dee27de](https://github.com/DialmasterOrg/Youtarr/commit/dee27dec3bf5bb8303bf4c3b8b5807c19409a37c))
* clarify API keys support single videos only ([7ae79b4](https://github.com/DialmasterOrg/Youtarr/commit/7ae79b447645fedfa4c2e0db936a69d54279c075))
* update CONTRIBUTING.md and DEVELOPMENT.md for dev branch workflow ([4ff0f47](https://github.com/DialmasterOrg/Youtarr/commit/4ff0f47268bd8e1644826b8de08a8080333b29f7))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.55.0...v1.56.0

## [v1.55.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.55.0) - 2025-12-10

### Features

* add swagger-jsdoc and swagger-ui-express dependencies ([8a23f4f](https://github.com/DialmasterOrg/Youtarr/commit/8a23f4fa889d0f7c75e41a7c14fb3640f8cb635a))
* add Swagger/OpenAPI configuration with API documentation ([70d2613](https://github.com/DialmasterOrg/Youtarr/commit/70d26136ea1978ef1b35f8c7b2ac439d8a8c7dae))
* **#287:** subfolder enhance / optimize perf ([81a0a03](https://github.com/DialmasterOrg/Youtarr/commit/81a0a03a0ea1f7411c494ecea8125f845ea719eb)), closes [#287](https://github.com/DialmasterOrg/Youtarr/issues/287)


### Bug Fixes

* **ci:** move coverage comment to separate workflow for fork PR support ([04658f5](https://github.com/DialmasterOrg/Youtarr/commit/04658f5d49357aef4f3645b44442aefc1477f9cb))
* auto-detect ARM architecture for MariaDB volume configuration ([ef8974d](https://github.com/DialmasterOrg/Youtarr/commit/ef8974dcccb2d199abdb9cac820a55e5effc8832))


### Tests

* update backend tests for modular route structure ([6389d6b](https://github.com/DialmasterOrg/Youtarr/commit/6389d6b3df78a12ec93da7d97619ddf3d74dd002))


### Code Refactoring

* extract API routes into modular route files ([16b7faf](https://github.com/DialmasterOrg/Youtarr/commit/16b7faf6e9a87e73e8139948874db8e388eac481))
* update server.js to use modular route system ([c776022](https://github.com/DialmasterOrg/Youtarr/commit/c7760229614097f4ca29091276e1feb36da8e80c))


### Documentation

* add ARM architecture guidance for manual docker compose users ([956bebc](https://github.com/DialmasterOrg/Youtarr/commit/956bebccf87b388d232da4d30df7ccc9f47afdb9))
* add contributors page ([0459771](https://github.com/DialmasterOrg/Youtarr/commit/04597714e05a0b8f2c6bc4f08e4dddebd5e877c4))
* Add link to Patreon ([07ca0ed](https://github.com/DialmasterOrg/Youtarr/commit/07ca0ed937284f8430e2be1800015c306f27ce79))
* update CHANGELOG for v1.54.1 [skip ci] ([be3f89e](https://github.com/DialmasterOrg/Youtarr/commit/be3f89e1b3d2ebc97307fd27a9abe286942b8387))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.54.1...v1.55.0

## [v1.54.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.54.1) - 2025-11-24

### Bug Fixes

* **downloads:** special chars in channel names ([a4c2276](https://github.com/DialmasterOrg/Youtarr/commit/a4c2276c9d46d8390b848789c4a92ae873f6ca34))


### Documentation

* update CHANGELOG for v1.54.0 [skip ci] ([ca3beb7](https://github.com/DialmasterOrg/Youtarr/commit/ca3beb778815fa6fd7e83ac3ae87ac87c324eddf))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.54.0...v1.54.1

## [v1.54.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.54.0) - 2025-11-24

### Features

* **channels:** add pagination/sort/filtering to Your Channels ([ed2406c](https://github.com/DialmasterOrg/Youtarr/commit/ed2406cff2e90f262a01f5af073ab496743f1a57))


### Documentation

* update CHANGELOG for v1.53.2 [skip ci] ([1a30714](https://github.com/DialmasterOrg/Youtarr/commit/1a30714cd6b3a0003e846cf2e9e2a5d2af490198))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.53.2...v1.54.0

## [v1.53.2](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.53.2) - 2025-11-22

### Bug Fixes

* improve database resilience and platform compatibility ([974c743](https://github.com/DialmasterOrg/Youtarr/commit/974c7433859cd552a997fa10bbf91ac7c17b482b))
* **db:** resolve custom user auth issues and improve config clarity ([21b7ada](https://github.com/DialmasterOrg/Youtarr/commit/21b7adac2779608ec0c68231a7be5f9f8bf05eac))


### Documentation

* major documentation restructure ([0bc28b6](https://github.com/DialmasterOrg/Youtarr/commit/0bc28b67cc071c154d56b51f04f2c93b1bab926a))
* update CHANGELOG for v1.53.1 [skip ci] ([aa3c2a6](https://github.com/DialmasterOrg/Youtarr/commit/aa3c2a6d5037e677d651d3ab06d5df1eb45e9897))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.53.1...v1.53.2

## [v1.53.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.53.1) - 2025-11-19

### Bug Fixes

* increase video validation timeout from 10s to 60s ([d5d074c](https://github.com/DialmasterOrg/Youtarr/commit/d5d074c932054dce04a8281eddaee1fc66180207))


### Documentation

* update CHANGELOG for v1.53.0 [skip ci] ([66395f6](https://github.com/DialmasterOrg/Youtarr/commit/66395f6dde6019e74a1d60b0c53caeb53534e1da))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.53.0...v1.53.1

## [v1.53.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.53.0) - 2025-11-19

### Features

* add ARM64 multi-architecture Docker image support ([729384d](https://github.com/DialmasterOrg/Youtarr/commit/729384d22ca49baa40e7289a38f54eddb48e7270))


### Bug Fixes

* add crossorigin attribute to manifest link to prevent CORS warnings ([49fd64b](https://github.com/DialmasterOrg/Youtarr/commit/49fd64b238363496881b734d52bf6129f66bc20c))
* Channel List styling ([9154773](https://github.com/DialmasterOrg/Youtarr/commit/915477324c27ca6f335f158e8c30c4caa6674a03))


### Documentation

* add Apple Silicon troubleshooting for MariaDB virtiofs corruption ([b566139](https://github.com/DialmasterOrg/Youtarr/commit/b566139fe364fc654ebbe57ab0f6e2c52b9fe4de))
* update CHANGELOG for v1.52.0 [skip ci] ([9cfffb7](https://github.com/DialmasterOrg/Youtarr/commit/9cfffb70d7797a20387b8d94b1a292f7482e05ac))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.52.0...v1.53.0

## [v1.52.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.52.0) - 2025-11-15

### Features

* add dark mode theme support with toggle in configuration ([2a4cf68](https://github.com/DialmasterOrg/Youtarr/commit/2a4cf681cb5651dee538ed08bcd48ab7ab9d49b2))


### Documentation

* update CHANGELOG for v1.51.1 [skip ci] ([c3efa2d](https://github.com/DialmasterOrg/Youtarr/commit/c3efa2d02c16e905ca393ef72cf176dfa8f5764a))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.51.1...v1.52.0

## [v1.51.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.51.1) - 2025-11-15

### Bug Fixes

* relocate config.example.json to /app/server for Elfhosted compatibility ([0db5ade](https://github.com/DialmasterOrg/Youtarr/commit/0db5adeb78fd3dafd57ef60e5b462be6138e0686))


### Documentation

* update CHANGELOG for v1.51.0 [skip ci] ([0182737](https://github.com/DialmasterOrg/Youtarr/commit/01827370268c5ccc64ba81d412a92b242874f219))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.51.0...v1.51.1

## [v1.51.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.51.0) - 2025-11-15

### Features

* add advanced settings section with proxy and rate limiting ([21c4a01](https://github.com/DialmasterOrg/Youtarr/commit/21c4a01be541b2fc677507357240d8215d9f43f1))
* surface yt-dlp version and normalize rate-limit IP ([b94cd6a](https://github.com/DialmasterOrg/Youtarr/commit/b94cd6a74dd9e98fdd89938f5f6990bc0b54bd57))


### Code Refactoring

* Configuration ([8e41f97](https://github.com/DialmasterOrg/Youtarr/commit/8e41f97ba0bf45a9f26097beb1ddb1b02b843697))


### Documentation

* update CHANGELOG for v1.50.1 [skip ci] ([dd19493](https://github.com/DialmasterOrg/Youtarr/commit/dd194936cee8340b8142cd4aff926ed90ca4fd01))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.50.1...v1.51.0

## [v1.50.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.50.1) - 2025-11-13

### Bug Fixes

* terminated download history and Channel UI ([748d46e](https://github.com/DialmasterOrg/Youtarr/commit/748d46ed0082c9a43b7f3d1a5b443552b0aa16a3))


### Documentation

* improve AUTH_PRESET credential documentation and validation feedback ([b372829](https://github.com/DialmasterOrg/Youtarr/commit/b3728297fe1755c29fb6d1cbbb1e1be0540ad91e))
* update CHANGELOG for v1.50.0 [skip ci] ([e823431](https://github.com/DialmasterOrg/Youtarr/commit/e823431a25bc6a8e5ce6dbb00f16b8c6c6568bfa))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.50.0...v1.50.1

## [v1.50.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.50.0) - 2025-11-11

### Features

* add HTTPS support for Plex server connections ([30e5b75](https://github.com/DialmasterOrg/Youtarr/commit/30e5b7510dcba95a91c58c7d980b56a6eddd9d90))
* improve update instructions and add colorized console output ([99187b6](https://github.com/DialmasterOrg/Youtarr/commit/99187b616ffb6b5eade16de0eb72875e77155ecd))


### Documentation

* update CHANGELOG for v1.49.1 [skip ci] ([b2d8db0](https://github.com/DialmasterOrg/Youtarr/commit/b2d8db08cc802128515b704b0adedcd9ec4fcb87))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.49.1...v1.50.0

## [v1.49.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.49.1) - 2025-11-10

### Bug Fixes

* Fix for yt-dlp temp directory behavior on elfhosted ([d2f68a4](https://github.com/DialmasterOrg/Youtarr/commit/d2f68a4863480309978c1c25ea5603cab43a9f47))
* Set TMPDIR for all yt-dlp invocations ([dfee084](https://github.com/DialmasterOrg/Youtarr/commit/dfee084cd732c8a95c26668b5831be343d16bf8a))


### Documentation

* update CHANGELOG for v1.49.0 [skip ci] ([8e18cda](https://github.com/DialmasterOrg/Youtarr/commit/8e18cda81ef38131187b0b10140b64264436a0b2))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.49.0...v1.49.1

## [v1.49.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.49.0) - 2025-11-10

### Features

* add database health check and error overlay ([935b181](https://github.com/DialmasterOrg/Youtarr/commit/935b181104bf734204f543535340658c570aa35c))
* enhance database error handling with auto-recovery and improved UX ([1c37193](https://github.com/DialmasterOrg/Youtarr/commit/1c37193ab00dadfa9d13e3cfaff67689b1eb9424))


### Bug Fixes

* Use canonical channel thumbs part 2 ([58930ee](https://github.com/DialmasterOrg/Youtarr/commit/58930ee9e071fe2937a88923d6e7b0a8ac42d7e2))
* Use canonical YT URL for channel video thumbs ([339e52c](https://github.com/DialmasterOrg/Youtarr/commit/339e52c3e1281e72e8bd8c2fdcbd66f2f707a7bb))


### Code Refactoring

* startup scripts, infra, documentation ([b02316f](https://github.com/DialmasterOrg/Youtarr/commit/b02316fbf880481cfd58c408df7266b947089273))


### Documentation

* improve Docker Compose installation documentation ([690dba6](https://github.com/DialmasterOrg/Youtarr/commit/690dba6ac00d200cf68421af947d1ae2fca07788))
* streamline development documentation and remove deprecated scripts ([cf2418a](https://github.com/DialmasterOrg/Youtarr/commit/cf2418ad13093f07d1f1ce259cbaadbee7329522))
* update CHANGELOG for v1.48.0 [skip ci] ([e9ca9dc](https://github.com/DialmasterOrg/Youtarr/commit/e9ca9dc0c3bd19c9d0d65845dc4e413fdb45f54f))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.48.0...v1.49.0

## [v1.48.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.48.0) - 2025-11-05

### Features

* add ignore flag for channel videos to prevent auto-downloads ([8573795](https://github.com/DialmasterOrg/Youtarr/commit/85737952fcd34b43f79020f9139dc7ab78b3806d))


### Bug Fixes

* prevent page reload when toggling video ignore status ([e7b1679](https://github.com/DialmasterOrg/Youtarr/commit/e7b1679d909e2c537d2568220b120cb5d920ba77))


### Documentation

* update CHANGELOG for v1.47.1 [skip ci] ([9fc9197](https://github.com/DialmasterOrg/Youtarr/commit/9fc9197b361c549f2e1c6fba3197d247dc41dd08))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.47.1...v1.48.0

## [v1.47.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.47.1) - 2025-11-04

### Bug Fixes

* prevent timeout during long video post-processing operations ([3678372](https://github.com/DialmasterOrg/Youtarr/commit/3678372ac998620f0d3acd0c62afabe87d8290f4))


### Documentation

* add Synology NAS installation guide ([9d92498](https://github.com/DialmasterOrg/Youtarr/commit/9d924985c1006b447c4ffdfbd0facb301d0fe121))
* Remove time references ([cdb560f](https://github.com/DialmasterOrg/Youtarr/commit/cdb560f8f7279ab2031c853f2de1589eacd91f52))
* update CHANGELOG for v1.47.0 [skip ci] ([c347b73](https://github.com/DialmasterOrg/Youtarr/commit/c347b739d35592e85006cdd0cb0a0c9aed0c03fc))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.47.0...v1.47.1

## [v1.47.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.47.0) - 2025-11-03

### Features

* add channel download filters with duration and regex support ([a4996e1](https://github.com/DialmasterOrg/Youtarr/commit/a4996e1d4dccfef4e350d5507a2078ab654f5414))
* add filter indicators to channel manager and channel page UI ([71c15a6](https://github.com/DialmasterOrg/Youtarr/commit/71c15a605bcd51c9e93345deef170e9298a0e455))


### Bug Fixes

* Channel settings text for MB ([f41869c](https://github.com/DialmasterOrg/Youtarr/commit/f41869cf6dbbb58be8325267faa47132ca2bc29e))


### Documentation

* remove migrations volume mount references and improve Docker setup docs ([f94c8d0](https://github.com/DialmasterOrg/Youtarr/commit/f94c8d04439e580f9b822217b267a3e5ebbd6e2d))
* update CHANGELOG for v1.46.2 [skip ci] ([8084df4](https://github.com/DialmasterOrg/Youtarr/commit/8084df489f72104af834c649703aedfb7401ece4))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.46.2...v1.47.0

## [v1.46.2](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.46.2) - 2025-11-02

### Bug Fixes

* display current channel name during grouped channel downloads ([81a03a3](https://github.com/DialmasterOrg/Youtarr/commit/81a03a3662294452edff9ccfe08c0c089f2925bf))
* ensure all videos from multi-group downloads are persisted and displayed correctly ([4372305](https://github.com/DialmasterOrg/Youtarr/commit/43723057da7cd5e9a7fe0f05cbed910d8891b4e1))
* ensure database updates complete and job history shows all videos ([0ac02fa](https://github.com/DialmasterOrg/Youtarr/commit/0ac02fa5695904ad7fb62609dc97f1884651cbeb))
* persist manual download videos to database before job completion ([26f3abc](https://github.com/DialmasterOrg/Youtarr/commit/26f3abcf7f8db390c8180838f2c7de511265f051))
* prevent premature job completion in multi-group downloads ([4f33e34](https://github.com/DialmasterOrg/Youtarr/commit/4f33e34b6332b9a748120a84471bd61a0254233a))
* update channel sub_folder in database before file operations ([18a8f82](https://github.com/DialmasterOrg/Youtarr/commit/18a8f825c37e93642e130490344dc5d1b56e0515))
* **docker:** remove migrations volume mount from production compose files ([f9aa22b](https://github.com/DialmasterOrg/Youtarr/commit/f9aa22b14d456999dbcd3db3b230813fc08a3e75))


### Documentation

* update CHANGELOG for v1.46.0 [skip ci] ([0f4e0c1](https://github.com/DialmasterOrg/Youtarr/commit/0f4e0c1d867bba7ff60f029cad78cd6caba8a800))
* update CHANGELOG for v1.46.1 [skip ci] ([5111eee](https://github.com/DialmasterOrg/Youtarr/commit/5111eeee29ad66ee0d00607e9893692e5308b3c8))
* **docker:** remove migrations volume and add critical warning ([f34a3fd](https://github.com/DialmasterOrg/Youtarr/commit/f34a3fdc602634fbf8791bae7e7fe4cdf663c197))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.46.1...v1.46.2

## [v1.46.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.46.1) - 2025-11-01



**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.46.0...v1.46.1

## [v1.46.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.46.0) - 2025-10-30

### Features

* use video filename for video posters instead of generic poster.jpg ([c779e03](https://github.com/DialmasterOrg/Youtarr/commit/c779e0369e0a3c4fbdb830cf852a4a4b0cc639c7))


### Bug Fixes

* prevent stuck pending jobs blocking download queue ([c69ea6e](https://github.com/DialmasterOrg/Youtarr/commit/c69ea6e10afbec87c2cf2fb5615b54b13c7459f7))


### Documentation

* update CHANGELOG for v1.45.1 [skip ci] ([20c3b4a](https://github.com/DialmasterOrg/Youtarr/commit/20c3b4aa65fd086a881c09238622dbb5ebb7dc3e))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.45.1...v1.46.0

## [v1.45.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.45.1) - 2025-10-26

### Bug Fixes

* **#120:** fix download history for channel downloads ([f82a15c](https://github.com/DialmasterOrg/Youtarr/commit/f82a15cb62993ca0eb8f85f76b64b0787746f5fa))


### Documentation

* update CHANGELOG for v1.45.0 [skip ci] ([be51d54](https://github.com/DialmasterOrg/Youtarr/commit/be51d548a5d4471f7179c5537814cc9d3adb25f2))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.45.0...v1.45.1

## [v1.45.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.45.0) - 2025-10-26

### Features

* **#120:** channel level overrides WIP... ([3095632](https://github.com/DialmasterOrg/Youtarr/commit/309563210b5a759cbd55388c841710af55e5ab4f)), closes [#120](https://github.com/DialmasterOrg/Youtarr/issues/120)
* **#120:** sync channel settings updates and honor queued override settings ([c0ae2f8](https://github.com/DialmasterOrg/Youtarr/commit/c0ae2f8bfedfbeb51f37dd7dc79f2b71dc66f0e0)), closes [#120](https://github.com/DialmasterOrg/Youtarr/issues/120)


### Documentation

* update CHANGELOG for v1.44.0 [skip ci] ([0c7b34b](https://github.com/DialmasterOrg/Youtarr/commit/0c7b34bd9e1e8ceb1e52d426872d107086569530))
* **#120:** document channel-level configuration overrides ([2878a2d](https://github.com/DialmasterOrg/Youtarr/commit/2878a2d2d7615fc156ea06ad7614c9d0864f228b)), closes [#120](https://github.com/DialmasterOrg/Youtarr/issues/120)

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.44.0...v1.45.0

## [v1.44.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.44.0) - 2025-10-22

### Features

* **downloads:** show 403 errors in UI + new yt-dlp ([43f450e](https://github.com/DialmasterOrg/Youtarr/commit/43f450e360ead51d6055160bf0e165227ac38c58))


### Performance Improvements

* **downloads:** throttle websocket progress updates to reduce overhead ([08b5833](https://github.com/DialmasterOrg/Youtarr/commit/08b5833a307330a366a6a8817104e24988f1d1fb))


### Documentation

* update CHANGELOG for v1.43.0 [skip ci] ([cd23bb9](https://github.com/DialmasterOrg/Youtarr/commit/cd23bb92f478f7ec37b07469960e2f265ac73548))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.43.0...v1.44.0

## [v1.43.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.43.0) - 2025-10-18

### Features

* adopt structured logging with pino for backend ([36acfe2](https://github.com/DialmasterOrg/Youtarr/commit/36acfe2ce0e3de3ce4e4a2ae345daf11657a8fcf))
* **subtitles:** add subtitle download support and fix filename handling ([149cb0b](https://github.com/DialmasterOrg/Youtarr/commit/149cb0bd4c5ddac4a2f182f0b3ef5a127bd33970)), closes [#243](https://github.com/DialmasterOrg/Youtarr/issues/243)


### Bug Fixes

* improve ffmpeg thumbnail processing quality and logging ([c76e02f](https://github.com/DialmasterOrg/Youtarr/commit/c76e02fb75543c1b4eb4613592167a262b4e154e))


### Documentation

* update CHANGELOG for v1.42.2 [skip ci] ([b265452](https://github.com/DialmasterOrg/Youtarr/commit/b26545278f931d7c21e7788ff591b9a7a3d73adb))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.42.2...v1.43.0

## [v1.42.2](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.42.2) - 2025-10-12

### Bug Fixes

* improve loading message clarity during video fetching ([d4a4e62](https://github.com/DialmasterOrg/Youtarr/commit/d4a4e62f0e0220bc9c2d22a1b9a30ae51fa70e12))
* prevent downloads of live streaming videos ([42b79d5](https://github.com/DialmasterOrg/Youtarr/commit/42b79d5d05d8606f0605758af8bb272950ddfc68))


### Documentation

* clarify docker compose environment variable requirements ([c42512d](https://github.com/DialmasterOrg/Youtarr/commit/c42512d9b482e8b7f9cd9d249cfc081501178199))
* update CHANGELOG for v1.42.1 [skip ci] ([f5f75d4](https://github.com/DialmasterOrg/Youtarr/commit/f5f75d47527f5e7de8cb7949c17b3e9b67380f33))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.42.1...v1.42.2

## [v1.42.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.42.1) - 2025-10-12

### Bug Fixes

* prevent infinite loop in config file watcher ([edbc1ba](https://github.com/DialmasterOrg/Youtarr/commit/edbc1ba8d7b05b203a765da318cc7711cff192c2))
* refine ChannelVideos UI for better desktop/mobile experience ([011517f](https://github.com/DialmasterOrg/Youtarr/commit/011517f58c8770d4f0fcdf6ac054be4468c36fdf))


### Documentation

* update CHANGELOG for v1.42.0 [skip ci] ([dfbfbbd](https://github.com/DialmasterOrg/Youtarr/commit/dfbfbbdde6db7c4a2bb691b6a2346a1fdd7270cb))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.42.0...v1.42.1

## [v1.42.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.42.0) - 2025-10-11

### Features

* add temp directory download processing with Elfhosted platform support ([f000dbe](https://github.com/DialmasterOrg/Youtarr/commit/f000dbea602c8bb764466d1d538ab1e0c65f05a9))


### Bug Fixes

* replace lastFetched with per-tab lastFetchedByTab tracking ([e0485fe](https://github.com/DialmasterOrg/Youtarr/commit/e0485fe43ebd0b3e9ebab555228a15ef7e1f172f))


### Documentation

* update CHANGELOG for v1.41.0 [skip ci] ([a21d892](https://github.com/DialmasterOrg/Youtarr/commit/a21d892c335fbdc53bb5eba47c1c8f2cfa0bac0c))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.41.0...v1.42.0

## [v1.41.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.41.0) - 2025-10-11

### Features

* implement job termination cleanup and video recovery ([f5e41cf](https://github.com/DialmasterOrg/Youtarr/commit/f5e41cf0f62e5031bdecd0c14dc9d922e57c39b2))


### Bug Fixes

* resolve channel addition failure when only shorts tab exists ([3c7f970](https://github.com/DialmasterOrg/Youtarr/commit/3c7f9704288d36afc71c0c23f376629af077915c))


### Tests

* update channelModule tests for recent API changes ([9844a97](https://github.com/DialmasterOrg/Youtarr/commit/9844a97b6570c7685b88b9f390016d765d46d02b))


### Documentation

* update CHANGELOG for v1.40.0 [skip ci] ([f8ff819](https://github.com/DialmasterOrg/Youtarr/commit/f8ff8198d5433000de782e6d7d7b78cd035cfe3b))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.40.0...v1.41.0

## [v1.40.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.40.0) - 2025-10-09

### Features

* add job termination and improve channel page loading states ([c0a0dd4](https://github.com/DialmasterOrg/Youtarr/commit/c0a0dd41938145db0ac8b199d0ccc53cd53d22a5))
* add queued jobs visibility to download progress ([4633894](https://github.com/DialmasterOrg/Youtarr/commit/46338947d36afbc8b5e846a7965a95d2ff64d67c))


### Bug Fixes

* ensure channelvideos publishedAt always reflects YouTube sort order ([6862900](https://github.com/DialmasterOrg/Youtarr/commit/6862900613b00020cad98d0a6b3c8a0bed154999))
* ensure ETA remains visible on mobile in download progress ([f8e8358](https://github.com/DialmasterOrg/Youtarr/commit/f8e83589e77d447bdb03c04aebc0d4ae96fb3139))


### Documentation

* update CHANGELOG for v1.39.1 [skip ci] ([69259de](https://github.com/DialmasterOrg/Youtarr/commit/69259debae98736f38ee84a69ffb7b9a9d71ddba))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.39.1...v1.40.0

## [v1.39.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.39.1) - 2025-10-09

### Bug Fixes

* prevent overlapping channel downloads and improve ETA display ([2f53786](https://github.com/DialmasterOrg/Youtarr/commit/2f5378694d8b470290805704ca43d594e8ca7794))


### Documentation

* update CHANGELOG for v1.39.0 [skip ci] ([05605fd](https://github.com/DialmasterOrg/Youtarr/commit/05605fdbd54633bfa5fb87cb591e99fe8e45a48e))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.39.0...v1.39.1

## [v1.39.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.39.0) - 2025-10-08

### Features

* add support for downloading shorts and live streams from YouTube channels ([c020e0b](https://github.com/DialmasterOrg/Youtarr/commit/c020e0b4533459ed143119e1f59a1dc0a5a2b26e))
* handle missing and approximate publish dates ([a0b4708](https://github.com/DialmasterOrg/Youtarr/commit/a0b4708d2ba6cc73560c88389de30c2002b0672b))


### Code Refactoring

* Break up ChannelVideos into more maintainable structure ([6de14a7](https://github.com/DialmasterOrg/Youtarr/commit/6de14a7d7d323eddbcaeaa1015939ad8407c49de))


### Documentation

* update CHANGELOG for v1.38.0 [skip ci] ([695dc98](https://github.com/DialmasterOrg/Youtarr/commit/695dc98e97c26e394981e511bbbea6d3b3ad341b))
* Update Readme for live/shorts support ([9a409f5](https://github.com/DialmasterOrg/Youtarr/commit/9a409f51d9a6b1cd4d9fc05440153c4630bca560))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.38.0...v1.39.0

## [v1.38.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.38.0) - 2025-10-06

### Features

* add automatic video removal with dry-run preview ([fb16aea](https://github.com/DialmasterOrg/Youtarr/commit/fb16aeab59dcec73e04885212c8bb2434ea43535))
* add video codec preference configuration ([08661fb](https://github.com/DialmasterOrg/Youtarr/commit/08661fbb0d7bdbb81c77c0d89ab3436e4a11fe88))
* add video deletion functionality to channel page ([2300f1c](https://github.com/DialmasterOrg/Youtarr/commit/2300f1cadebc0b9805d8e311ee304f4118807756))
* standardize health checks with curl and update endpoint path ([e5b243d](https://github.com/DialmasterOrg/Youtarr/commit/e5b243d102d36e4392367c68e1d5d30ce1eef1e7))


### Bug Fixes

* newly uploaded videos get last_downloaded_at ([5cb5fb8](https://github.com/DialmasterOrg/Youtarr/commit/5cb5fb8a19035e92ba2ec2e224735dd6a1096f76))


### Tests

* speed up Configuration component tests ([77be651](https://github.com/DialmasterOrg/Youtarr/commit/77be65154f6381540ca4b298a7377bd917e2b375))


### Documentation

* update CHANGELOG for v1.37.0 [skip ci] ([e87427c](https://github.com/DialmasterOrg/Youtarr/commit/e87427cbccd2a19e9419c37c80e23f3796d2a5ad))
* Update documentation for Unraid ([e0eeb67](https://github.com/DialmasterOrg/Youtarr/commit/e0eeb67dac121f68170c8987d6dce914bd48edb4))
* Update documentation for video removal ([d540ac2](https://github.com/DialmasterOrg/Youtarr/commit/d540ac2a4dd50336b13dd8730bc3489aabfc6aa9))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.37.0...v1.38.0

## [v1.37.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.37.0) - 2025-10-04

### Features

* bootstrap admin credentials from AUTH_PRESET env vars ([3ff5988](https://github.com/DialmasterOrg/Youtarr/commit/3ff598819ddbb0b86f78fd69842b00cc0199287b))


### Documentation

* update CHANGELOG for v1.36.0 [skip ci] ([37581eb](https://github.com/DialmasterOrg/Youtarr/commit/37581eb26abac8ae2eb198d3cf3c3414f0472d4d))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.36.0...v1.37.0

## [v1.36.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.36.0) - 2025-10-04

### Features

* add external database support with helper scripts and documentation ([4173099](https://github.com/DialmasterOrg/Youtarr/commit/41730995f3f097cb9a38851dec73f26cf6de66e2))
* include migrations in Docker image for UNRAID support ([ae6abaf](https://github.com/DialmasterOrg/Youtarr/commit/ae6abaff08ad597e9c56c2d7fe4dec4326e7e76b))


### Documentation

* update CHANGELOG for v1.35.0 [skip ci] ([6643127](https://github.com/DialmasterOrg/Youtarr/commit/6643127f00a1b7e95fc9b40bda10593369fd7d35))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.35.0...v1.36.0

## [v1.35.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.35.0) - 2025-10-04

### Features

* add --no-auth flag ([5e12a17](https://github.com/DialmasterOrg/Youtarr/commit/5e12a17ee70be331967854fec309bed4fd12cb75))
* add Discord notifications for new video downloads ([974202e](https://github.com/DialmasterOrg/Youtarr/commit/974202e68e996232a5b86a335bee3868e0823157))
* support YouTube live stream URL format ([5a70eaf](https://github.com/DialmasterOrg/Youtarr/commit/5a70eaf4def1c8da8bb9e67513b83abdcb525243))
* track video download timestamps and improve metadata ([a409879](https://github.com/DialmasterOrg/Youtarr/commit/a409879dcde88f57ce7b2d6be2dad30705af2847))


### Documentation

* update CHANGELOG for v1.34.0 [skip ci] ([45b3507](https://github.com/DialmasterOrg/Youtarr/commit/45b35079bc543fd397b81a90598435af8865a716))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.34.0...v1.35.0

## [v1.34.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.34.0) - 2025-10-03

### Features

* add media_type and youtube_removed fields to video tracking ([516809f](https://github.com/DialmasterOrg/Youtarr/commit/516809fd7e8eb6047d0809ad3c1a0307e226c042))
* display media type badges on channelvideos ([2cfaf7c](https://github.com/DialmasterOrg/Youtarr/commit/2cfaf7cdd15a83e2ab96a183a8db1bda4fbaeeab))
* surface removed YouTube status and media types ([c8d003a](https://github.com/DialmasterOrg/Youtarr/commit/c8d003ac2dd850d8e259e7a23cc2cc4f268e0d82))


### Bug Fixes

* apply local thumbnail fallback to all YouTube-removed videos ([fe48162](https://github.com/DialmasterOrg/Youtarr/commit/fe48162810d0cc006ba6ef197c6f82e9c6852d2d))
* private videos and small UI issue ([fbb8fb6](https://github.com/DialmasterOrg/Youtarr/commit/fbb8fb6112edefd1c13ad194388af7779da770c6))
* remove auto-scroll when changing pagination pages ([e2bca11](https://github.com/DialmasterOrg/Youtarr/commit/e2bca11891b007bedcf8032a7d84ae5b5d0cdd65))
* upgrade axios to 1.12.0 to resolve security vulnerabilities ([dbc3f40](https://github.com/DialmasterOrg/Youtarr/commit/dbc3f4080d95125afa5b1311f00e65d52cbb261c)), closes [#85](https://github.com/DialmasterOrg/Youtarr/issues/85) [#69](https://github.com/DialmasterOrg/Youtarr/issues/69)


### Tests

* fix password mismatch test timeout in CI ([f4352c6](https://github.com/DialmasterOrg/Youtarr/commit/f4352c6e034e1e13438eff88a4077f4f24bef442))
* Fix tests failing only in CICD ([3f80332](https://github.com/DialmasterOrg/Youtarr/commit/3f80332b82bd2d6096becc647cdf20307567dc6c))


### Documentation

* update CHANGELOG for v1.33.0 [skip ci] ([dc6884b](https://github.com/DialmasterOrg/Youtarr/commit/dc6884bf3192ad6dd1a588dff0f9e215fcfb8d68))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.33.0...v1.34.0

## [v1.33.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.33.0) - 2025-10-01

### Features

* add compact list view and always-visible pagination for mobile ([f7bd856](https://github.com/DialmasterOrg/Youtarr/commit/f7bd85602f7b04019a5ac145ac08abad33bd143a))
* enchanced videos page with grid view and server-side pagination ([4d89541](https://github.com/DialmasterOrg/Youtarr/commit/4d8954115800f7b99e1fa2c23943311fe47ee43a))


### Bug Fixes

* remove duration filter from yt-dlp command ([555fbb3](https://github.com/DialmasterOrg/Youtarr/commit/555fbb3f6cf4c90e3c33f3beef3132541f37f119))


### Tests

* fix timing issue in password mismatch validation test ([7e40fba](https://github.com/DialmasterOrg/Youtarr/commit/7e40fbafcc41388e9c9f52e644bd9b37fbc2f71a))


### Documentation

* update CHANGELOG for v1.32.0 [skip ci] ([3732f89](https://github.com/DialmasterOrg/Youtarr/commit/3732f89463baaa57b2393238ca7150193c68ecc1))
* Update README [skip ci] ([40fe088](https://github.com/DialmasterOrg/Youtarr/commit/40fe088e1c82b55424efd8272119359fa15e7566))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.32.0...v1.33.0

## [v1.32.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.32.0) - 2025-09-28

### Features

* add channel search functionality to videos page filter menu ([1c9a385](https://github.com/DialmasterOrg/Youtarr/commit/1c9a385dd3726153a6346aa02fb8370dbf9569e4))
* add default resolution fetching to channel videos page ([81a118e](https://github.com/DialmasterOrg/Youtarr/commit/81a118e41c0d4d9d29903810eb6fcfa5cdd63187))
* improve manual download UX with better previously-downloaded video handling ([eee2964](https://github.com/DialmasterOrg/Youtarr/commit/eee29646b0c0bafd043e0a53ff3aac8f2bb6604e))
* video related enhancements ([e3cc418](https://github.com/DialmasterOrg/Youtarr/commit/e3cc41889fabdf3900842f60ddc58d9fdfb256ce))


### Bug Fixes

* improve database connection pooling and file metadata backfill reliability ([ead286e](https://github.com/DialmasterOrg/Youtarr/commit/ead286eb7cd852662a6bc666afa25556696cc6d0))
* improve video file detection with recursive subdirectory scanning ([fcef079](https://github.com/DialmasterOrg/Youtarr/commit/fcef0795c708393fee5aac53901d5e3e03d50493))
* remove spurious 0 rendering in video thumbnails ([49ce770](https://github.com/DialmasterOrg/Youtarr/commit/49ce7709d6ea8f1f04e11be893f46f140c2398c2))
* resolve video file path mismatches for special characters and timing issues ([e03e9b2](https://github.com/DialmasterOrg/Youtarr/commit/e03e9b26b778cf4bfdb0ce1a055871a872a72c59))
* use parameterized queries for video metadata updates to handle Unicode paths ([ef5f442](https://github.com/DialmasterOrg/Youtarr/commit/ef5f4429069f20d58638816d58b14aec669a22a4))


### Tests

* add unit tests for videoFileLocator module ([612ace1](https://github.com/DialmasterOrg/Youtarr/commit/612ace19ec8f69805e949a35d6ba2613417af173))


### Documentation

* update CHANGELOG for v1.31.0 [skip ci] ([89f5708](https://github.com/DialmasterOrg/Youtarr/commit/89f5708b66af3a6e628b984733272282251ac700))
* Update README.md [skip ci] ([7915689](https://github.com/DialmasterOrg/Youtarr/commit/791568965ac6e2ff563c10441d3d37e320568c5b))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.31.0...v1.32.0

## [v1.31.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.31.0) - 2025-09-27

### Features

* add Deno runtime to Docker image for future yt-dlp YouTube support ([6977506](https://github.com/DialmasterOrg/Youtarr/commit/6977506e3e61958b82475e111d865b190308c3e3)), closes [yt-dlp/yt-dlp#14404](https://github.com/yt-dlp/yt-dlp/issues/14404)


### Bug Fixes

* clean up yt-dlp temporary files on successful downloads ([e8cefd7](https://github.com/DialmasterOrg/Youtarr/commit/e8cefd709d3b75c685d92db43a34890600050fb4))
* correct coverage file paths and YAML syntax in CI workflows ([68a29af](https://github.com/DialmasterOrg/Youtarr/commit/68a29afd0e97c12fa6c29cd452ef5fe496994c31))
* prevent workflow loops and fix badge updates [skip ci] ([d65fc28](https://github.com/DialmasterOrg/Youtarr/commit/d65fc286ffaf987bc031699cfa4c747893d05c40))
* use ACTION_RUNNER_TOKEN for coverage badge updates to bypass branch protection ([d3172a2](https://github.com/DialmasterOrg/Youtarr/commit/d3172a2ea54f0556abf8f0a7cf26cea99e4b7899))


### Tests

* add more test coverage ([05627d9](https://github.com/DialmasterOrg/Youtarr/commit/05627d966d329b0ed20a98f777347bc14ba3d7ef))
* add more test coverage & CI ([b251448](https://github.com/DialmasterOrg/Youtarr/commit/b251448566d127e57116f99c59322fab97d965cb))
* more test coverage ([5cff61b](https://github.com/DialmasterOrg/Youtarr/commit/5cff61bd20f1896cf188930da05cf226fe7b9739))
* more test coverage and CI coverage checks ([e033507](https://github.com/DialmasterOrg/Youtarr/commit/e033507d45f0f1e38df39d073ba485bcbc3b0aaa))


### Documentation

* update CHANGELOG for v1.30.0 ([e468186](https://github.com/DialmasterOrg/Youtarr/commit/e4681867d183a1388ee06b0c1abf08081cd7bc3d))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.30.0...v1.31.0

## [v1.30.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.30.0) - 2025-09-27

### Features

* improve Plex connectivity setup and download error handling ([7020bf6](https://github.com/DialmasterOrg/Youtarr/commit/7020bf68647b483d2880029dfb410cb224c5525f))


### Bug Fixes

* hide Account & Security section when internal auth is disabled ([1ccdd22](https://github.com/DialmasterOrg/Youtarr/commit/1ccdd22c951e20dbd6f354a72207eeb4fcdc5587))


### Tests

* stabilize WSL Plex path suggestion scenario ([2ad2dc9](https://github.com/DialmasterOrg/Youtarr/commit/2ad2dc92d16244faa8ea0fd6080ece7c0881b237))


### Documentation

* update CHANGELOG for v1.29.3 ([26d4b13](https://github.com/DialmasterOrg/Youtarr/commit/26d4b13562520e2a9cf7b339f21664a3ea099aa0))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.29.3...v1.30.0

## [v1.29.3](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.29.3) - 2025-09-26

### Bug Fixes

* allow platform auth to bypass plex setup ([25c2731](https://github.com/DialmasterOrg/Youtarr/commit/25c2731c9506724bd2494596cc0acd2ba281fa4f))
* remove Python dependency from setup scripts ([82d4179](https://github.com/DialmasterOrg/Youtarr/commit/82d41793db0e405b3504d5b1587f3d731f68c188))


### Documentation

* update CHANGELOG for v1.29.2 ([9cda97a](https://github.com/DialmasterOrg/Youtarr/commit/9cda97aaf4d5934e9955ee787e674f28392fcad1))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.29.2...v1.29.3

## [v1.29.2](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.29.2) - 2025-09-26

### Bug Fixes

* prevent config overwrite while loading on Configuration page ([4790685](https://github.com/DialmasterOrg/Youtarr/commit/47906852cd58fa59ab0568a7884f384f959d5190))


### Code Refactoring

* modularize download pipeline and expand tests ([b6d1cc8](https://github.com/DialmasterOrg/Youtarr/commit/b6d1cc8c52e6db3da679c54751a9238ece8a3eb8))


### Documentation

* update CHANGELOG for v1.29.1 ([449b27e](https://github.com/DialmasterOrg/Youtarr/commit/449b27e92f995e6ebc37a4ce44817c9e6ac8efa6))
* Update README. Remove screenshots ([74ac5e4](https://github.com/DialmasterOrg/Youtarr/commit/74ac5e44615bba55d39e216406bf5d41b4708372))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.29.1...v1.29.2

## [v1.29.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.29.1) - 2025-09-24

### Bug Fixes

* disable Docker build caching to ensure latest yt-dlp is downloaded ([ca360d4](https://github.com/DialmasterOrg/Youtarr/commit/ca360d48f490d22afab59d540dab555239e36a83))


### Documentation

* update CHANGELOG for v1.29.0 ([2c2080b](https://github.com/DialmasterOrg/Youtarr/commit/2c2080b5382c0ed7e0d1fdc3419fc6b3da67d6e2))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.29.0...v1.29.1

## [v1.29.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.29.0) - 2025-09-24

### Features

* add Kodi/Jellyfin/Emby compatibility ([4dcaded](https://github.com/DialmasterOrg/Youtarr/commit/4dcaded4ec79ec8283230a6509757cb207bda0a2))
* add NFO file generation for Jellyfin/Kodi/Emby compatibility ([abd1c1e](https://github.com/DialmasterOrg/Youtarr/commit/abd1c1ee970166872e2958c00232e9d94c15e7e3))


### Bug Fixes

* prevent server crash on invalid YouTube channel URLs ([4f51213](https://github.com/DialmasterOrg/Youtarr/commit/4f51213b9cfbc64ae0f36ff33961caf7426f244d))


### Documentation

* update CHANGELOG for v1.28.0 ([281180d](https://github.com/DialmasterOrg/Youtarr/commit/281180dd35ad063016164a16ea5ec84aa8dd85ef))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.28.0...v1.29.0

## [v1.28.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.28.0) - 2025-09-24

### Features

* improve UI, nav, download progress feedback ([c53bbe1](https://github.com/DialmasterOrg/Youtarr/commit/c53bbe19ff1fa64dfa0aa6464a794bd25d036c31))
* **ui:** enhance navigation with icons and consistent styling ([d29cf8c](https://github.com/DialmasterOrg/Youtarr/commit/d29cf8c9f711833ea8903dfebc6bddae081a9a2e))


### Bug Fixes

* simplify video extraction to use direct tab URLs ([0fdf2ee](https://github.com/DialmasterOrg/Youtarr/commit/0fdf2ee46a5cf6444b55554032f755e4b7621dcf))


### Documentation

* update CHANGELOG for v1.27.0 ([c2633d7](https://github.com/DialmasterOrg/Youtarr/commit/c2633d78d56b05db6d18968aef0d002e5bb9f8ea))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.27.0...v1.28.0

## [v1.27.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.27.0) - 2025-09-23

### Features

* improve UI layout for channel page and video selection buttons ([3707768](https://github.com/DialmasterOrg/Youtarr/commit/37077682459b59d8f72e4073034f11e5d039f1e4))


### Bug Fixes

* hide update notification for Elfhosted platform users ([c3d2fca](https://github.com/DialmasterOrg/Youtarr/commit/c3d2fca86c5dfe48813c2ca4858c985fa21aeb97))
* make AppBar fixed on mobile to prevent scrolling off screen ([76bbb06](https://github.com/DialmasterOrg/Youtarr/commit/76bbb069888baf8777943d0530eb6c0d3c0108e9))
* migrate incorrect cronSchedule config field to channelDownloadFrequency ([b3cdbe4](https://github.com/DialmasterOrg/Youtarr/commit/b3cdbe47fb0e249df2ca4dda059682752c89e853))


### Documentation

* update CHANGELOG for v1.26.1 ([ddc4b33](https://github.com/DialmasterOrg/Youtarr/commit/ddc4b33c1d1f9d92fcf8d7c94e9399b19e275c31))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.26.1...v1.27.0

## [v1.26.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.26.1) - 2025-09-23

### Bug Fixes

* ensure DATA_PATH environment variable overrides config.json youtubeOutputDirectory ([2203c1d](https://github.com/DialmasterOrg/Youtarr/commit/2203c1dead76eb6c36d76c6a250712961c68c9c7))


### Documentation

* update CHANGELOG for v1.26.0 ([2f1bde0](https://github.com/DialmasterOrg/Youtarr/commit/2f1bde0eb53eee653cfad62df967af531d2dc2a9))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.26.0...v1.26.1

## [v1.26.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.26.0) - 2025-09-23

### Features

* add persistent warning for /tmp video directory and Elfhosted platform support ([ddb3047](https://github.com/DialmasterOrg/Youtarr/commit/ddb30478072d824f39dc816314d75eb3577864c9))


### Bug Fixes

* use system temp directory for batch download channel files ([3ab7c24](https://github.com/DialmasterOrg/Youtarr/commit/3ab7c24a76b39b62f850c16f0433716ec6e6f040))


### Documentation

* update CHANGELOG for v1.25.0 ([4793e9a](https://github.com/DialmasterOrg/Youtarr/commit/4793e9ac8e9a22c20359f14d079ca2cdc111ecdd))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.25.0...v1.26.0

## [v1.25.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.25.0) - 2025-09-22

### Features

* auto-create config.json for Docker deployments without setup.sh ([78131c0](https://github.com/DialmasterOrg/Youtarr/commit/78131c007b982eafe1bf9c50265043e86c7764c8))


### Bug Fixes

* extend minimum download timeout to 20 minutes ([28d8097](https://github.com/DialmasterOrg/Youtarr/commit/28d8097b1dca86da2dc8a00a4f9165124644d049))
* use system temp directory for channel JSON files ([9e79264](https://github.com/DialmasterOrg/Youtarr/commit/9e7926434225c3d1359e1f1e5195f1b13d96ce70))


### Documentation

* update CHANGELOG for v1.24.0 ([0f8470f](https://github.com/DialmasterOrg/Youtarr/commit/0f8470fe92becbf579c6b3f10415c2f155e4b8c3))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.24.0...v1.25.0

## [v1.24.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.24.0) - 2025-09-22

### Features

* add YouTube cookie support for bot detection bypass ([1fb5ef5](https://github.com/DialmasterOrg/Youtarr/commit/1fb5ef547cc96cafa9e6f844d65285597e32b09a))
* enhance download progress with visual feedback and persistence ([cf55319](https://github.com/DialmasterOrg/Youtarr/commit/cf5531911088da27e907082d2eb4ee20645b05cb))


### Bug Fixes

* Better yt-dlp error handling ([0ae6cea](https://github.com/DialmasterOrg/Youtarr/commit/0ae6ceaaddc54660ec9690315c1e5fd1185daf47))
* handle non-zero exit codes when all videos are skipped ([3317112](https://github.com/DialmasterOrg/Youtarr/commit/3317112cedcd98d1693622d661488b477aa1aa1c))
* prevent download progress replay on page reload ([f4e355b](https://github.com/DialmasterOrg/Youtarr/commit/f4e355b928bd59fbbad9cf76bd48d31fe65b9814))
* prevent negative video count display and remove duplicate completion messages ([ca564e7](https://github.com/DialmasterOrg/Youtarr/commit/ca564e728c256c1b2590896f569f5896fc95e019))
* remove debug logging for yt-dlp exit code investigation ([ba39138](https://github.com/DialmasterOrg/Youtarr/commit/ba3913846d8de7098b5b49825039e3be26dee47a))
* set executable permission on husky pre-commit hook ([54bf8c2](https://github.com/DialmasterOrg/Youtarr/commit/54bf8c285019683ab492a304d104408e0febc1fa))


### Documentation

* update CHANGELOG for v1.23.0 ([63966ab](https://github.com/DialmasterOrg/Youtarr/commit/63966ab22f6e8773430a69fd87e63b836e3269fd))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.23.0...v1.24.0

## [v1.23.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.23.0) - 2025-09-20

### Features

* add full platform deployment support for Elfhosted/Kubernetes ([4fccc0a](https://github.com/DialmasterOrg/Youtarr/commit/4fccc0afad1bff33e2b5f5341048c0f4623d0d82))


### Documentation

* update CHANGELOG for v1.22.0 ([96652ce](https://github.com/DialmasterOrg/Youtarr/commit/96652ce73f58283430c7232f8ffbc0e973007107))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.22.0...v1.23.0

## [v1.22.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.22.0) - 2025-09-18

### Features

* add configurable storage path for Kubernetes/Elfhosted platforms ([e5f0f2d](https://github.com/DialmasterOrg/Youtarr/commit/e5f0f2dd74626dcf0a3768a7cbabd3ce41c629e4))


### Documentation

* update CHANGELOG for v1.21.0 ([d2b2970](https://github.com/DialmasterOrg/Youtarr/commit/d2b2970b212ab1c4df367e9e4492ad8b6ec3982c))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.21.0...v1.22.0

## [v1.21.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.21.0) - 2025-09-18

### Features

* add select all button for undownloaded videos in channel view ([6d57070](https://github.com/DialmasterOrg/Youtarr/commit/6d57070f85029e7254bc2ba27dc6dbba8ddf20be))
* add SponsorBlock integration for automatic segment handling ([67dcf1f](https://github.com/DialmasterOrg/Youtarr/commit/67dcf1f5b17c84cc6b04b5b404ffbabcbdf9a4ab))


### Documentation

* update CHANGELOG for v1.20.0 ([bc86963](https://github.com/DialmasterOrg/Youtarr/commit/bc869638948c7ecdf5c3754badf96eb9a1961076))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.20.0...v1.21.0

## [v1.20.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.20.0) - 2025-09-18

### Features

* set downloaded video timestamps to original YouTube upload date ([40d360c](https://github.com/DialmasterOrg/Youtarr/commit/40d360c491bd17321984d4a34f4cea6109d6f05b))


### Bug Fixes

* Do not write unused playlist-metafiles for channels ([4661cde](https://github.com/DialmasterOrg/Youtarr/commit/4661cde1bb10351316ad59abe1d5b23a7e182fd9))
* Lint fix, remove unneccesary line ([f302394](https://github.com/DialmasterOrg/Youtarr/commit/f3023947c48e28fa7e34213ec33936f5e56110dd))


### Documentation

* add SSH tunneling instructions for headless server setup ([00946df](https://github.com/DialmasterOrg/Youtarr/commit/00946dfa5c0607adf050293fb78dcda9055b2925))
* update CHANGELOG for v1.19.0 ([cc7cc40](https://github.com/DialmasterOrg/Youtarr/commit/cc7cc405993e1c4c6830893a125b18764b72b2a1))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.19.0...v1.20.0

## [v1.19.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.19.0) - 2025-09-16

### Features

* add advanced manual download UI with video validation and custom settings ([0802b45](https://github.com/DialmasterOrg/Youtarr/commit/0802b45e86426f4a068c88642cd3f4dd5942dbd5))
* add dynamic workflow and job names for dry run clarity ([efbb640](https://github.com/DialmasterOrg/Youtarr/commit/efbb640237d894b86103a4966883881e5133c3c9))


### Bug Fixes

* enable new channels properly and add loading states to channel manager ([98fba9d](https://github.com/DialmasterOrg/Youtarr/commit/98fba9d5b83ce54a05589e94c2e7ba71c67da5a2))


### Documentation

* add ISC license and update README with standalone functionality ([92dc88d](https://github.com/DialmasterOrg/Youtarr/commit/92dc88d8944d1f7ceafa4dcd535858fc31b9d24d))
* update CHANGELOG for v1.18.1 ([f219b15](https://github.com/DialmasterOrg/Youtarr/commit/f219b15796a10c6acec79fe75304698dc949de2e))
* update documentation for accuracy and clarity ([24aac9d](https://github.com/DialmasterOrg/Youtarr/commit/24aac9d7b076ffdbab39dd9370dea93488304712))
* Update README with new download UI changes ([b4d958f](https://github.com/DialmasterOrg/Youtarr/commit/b4d958f114329b57f2e0b4dc00497703f489b79d))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.18.1...v1.19.0

## [v1.18.1](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.18.1) - 2025-09-14

### Bug Fixes

* update package versions before Docker build and optimize CI triggers ([78394c5](https://github.com/DialmasterOrg/Youtarr/commit/78394c5dc9b0ed2ec34c9bbe0f06235b3a393760))


### Documentation

* update CHANGELOG for v1.18.0 ([f526a80](https://github.com/DialmasterOrg/Youtarr/commit/f526a80e07675506d29e69b14cea6e7810337517))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.18.0...v1.18.1

## [v1.18.0](https://github.com/DialmasterOrg/Youtarr/releases/tag/v1.18.0) - 2025-09-14

### Features

* Create Release workflow enhancement ([2bfbbf0](https://github.com/DialmasterOrg/Youtarr/commit/2bfbbf07df623abc4b3c8783161b4511ebea7a2a))

**Full Changelog**: https://github.com/DialmasterOrg/Youtarr/compare/v1.17.31...v1.18.0
