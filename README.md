
# WeightTrace

WeightTrace helps Bittensor operators investigate quiet validators. It correlates the current UID registration, validator permit, recorded update and subnet cutoff at one finalized mainnet block. Pin a block to detect changes on a later read and download the evidence for an incident report.

The 65-second walkthrough shows the overdue validator, the live block comparison and the JSON evidence. [Watch the prototype walkthrough](https://drive.google.com/file/d/1LgbtuaIEPPZzkAdACiMg1vXO6KDgNZp4/view)

## What changed for UID 173?

An operator checking only the age of the last update would see the same warning twice. Checking the permit changes what to investigate. These two finalized Finney records cover the same hotkey and the same registration on subnet 19.

| UTC date | Block | Blocks since update | Permit | First thing to check |
| --- | --- | ---: | --- | --- |
| Dec 8, 2026 | [9,675,086](https://taostats.io/block/9675086) | 18,114 | Held | Why updates are overdue |
| Dec 24, 2026 | [9,795,693](https://taostats.io/block/9795693) | 138,721 | Absent | Eligibility to submit weights |

The cutoff was 7,200 blocks and the last update was at 9,656,972 in both records. These observations leave the timing and cause of the permit change open. Looking only at current permit holders would drop UID 173 from the later list altogether.

**Would a permit count have caught this?** Both [the first snapshot](public/demo.json) and [the second](public/permit-case.json) show 14 permits. The same 14 original registrations were still identifiable. UID 87 joined the permit list as 173 left. Of the two originally overdue validators, UID 65 remained overdue with a permit while UID 173 no longer held one. This is one recorded incident on one subnet.

**Replay offline** with `node --test test/permit-history.test.mjs` on Node.js 22.15 or newer, even before installing dependencies. In the dashboard, expand **Replay UID 173’s permit loss** and select **Download both records**. Comparing the saved case leaves your pinned baseline intact. To check the later block independently after setup, run `npm run inspect -- 19 --uid 173 --height 9795693`. Older states may require an archive provider.

![WeightTrace compares the two recorded blocks and offers both records as a single download](docs/permit-history.png)

## Run it

Use Node.js 22.15 or newer. From the project directory, run these commands.

~~~sh
npm ci
npm test
npm start
~~~

Open [the local dashboard](http://127.0.0.1:4187). In PowerShell, use npm.cmd if locally installed script policy blocks npm.ps1.

1. Load the saved mainnet example. Select a validator past cutoff, then one that is within cutoff. Each detail links back to the recorded chain blocks.
2. Select UID 173, click **Pin as baseline**, and enter `9795693` in Block for the recorded comparison. Leave Block empty for the latest finalized read. Choose **Read from Bittensor** on subnet 19. Both lookups include the selected UID while the baseline is pinned, even if it lost its permit. An explicit UID overrides the selection.
3. Read the comparison, then use **Download evidence** to save the finalized facts as JSON. The saved example and live reads are labeled in the interface.

The CLI outputs the same snapshot. Pass a subnet ID and, optionally, a UID or finalized block. These commands work in PowerShell, Bash and Command Prompt.

~~~sh
npm run inspect -- 19
npm run inspect -- 19 --uid 65
npm run inspect -- 19 --height 9675086
~~~

The default reader uses OnFinality’s no-key Finney RPC and falls back to the public Subtensor lite endpoint. Each snapshot comes from a single finalized anchor and identifies the source. Set WEIGHTTRACE_RPC_URL to use one Finney HTTPS endpoint of your choice. An archive endpoint can serve older states when a provider has pruned them. WEIGHTTRACE_PORT changes the local port if needed.

## Read the evidence

- The cutoff is floor(tempo × activity cutoff factor ÷ 1,000) blocks. The condition expires on the first block after the cutoff. The recorded chain activity flag is displayed separately.
- An update at the registration block alone is insufficient to establish a post-registration submission. The UI displays an awaiting-update condition in that case.
- For a commit-reveal subnet, a last update may record a commitment. Direct evidence of a reveal would require a separate read.
- The default list includes current permit holders. Use a specific UID to diagnose permit loss across two anchors. A changed hotkey or registration block ends the comparison for the earlier identity.
- Every successful snapshot carries the finalized hash, timestamp, source, subnet parameters and validator facts. On failure the dashboard identifies the previous block it still displays.

The bundled example was read from Finney at [block 9,675,086](https://taostats.io/block/9675086). On this block, UID 173 still held its permit but was 18,114 blocks past its last recorded update, beyond the 7,200-block cutoff. The same subnet also had validators within cutoff. The interface and CLI operate with read-only RPC. The browser sends its lookup to the local server.

## References

- [Bittensor cutoff factor](https://www.bittensor.com/docs/hyperparameters/activity-cutoff-factor)
- [Subtensor metagraph source](https://github.com/RaoFoundation/subtensor/blob/main/pallets/subtensor/src/rpc_info/metagraph.rs)
- [Weight submission rate limit](https://www.bittensor.com/docs/hyperparameters/weights-rate-limit)
- [Public RPC endpoints](https://onfinality.io/en/networks)

Built during the 2026 Bittensor Global Hackathon. The project uses Polkadot.js for reading and decoding runtime state.
