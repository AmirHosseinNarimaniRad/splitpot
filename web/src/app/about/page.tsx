import { addressUrl, TUSD8_ADDRESS } from "@aevum-kit/aevum";
import type { Metadata } from "next";
import { networks, repoUrl, sourceCommit } from "@/lib/env";

export const metadata: Metadata = { title: "About" };

const KIT_COMMIT = "https://github.com/qday-io/aevum-starter-kit/commit/e87bcff10fbaffcc920df658b2fdf79b4586b277";

export default function AboutPage() {
  const sourceUrl = repoUrl
    ? sourceCommit
      ? `${repoUrl}/blob/${sourceCommit}/contracts/src/SplitPot.sol`
      : `${repoUrl}/blob/main/contracts/src/SplitPot.sol`
    : undefined;

  return (
    <main className="shell">
      <section className="page-head">
        <div>
          <p className="eyebrow">About</p>
          <h1>How SplitPot works, and what you trust</h1>
          <p className="lede">A group checkout on QDay Aevum testnet, paid in tUSD8. One contract holds every pot. It has no owner and no admin.</p>
        </div>
      </section>

      <div className="docs-body" style={{ maxWidth: 820 }}>
        <section id="rules">
          <h2>The rules</h2>
          <ol>
            <li>The payee, the share, the number of seats and the deadline are fixed when the pot is created. Nobody can edit or cancel a pot.</li>
            <li>Each address pays exactly one share, once, per pot. The share is fixed, so nobody can pay too much or too little.</li>
            <li>The payment that fills the last seat sends the full total (share × seats) to the payee in the same transaction.</li>
            <li>
              If the deadline passes before the pot is full, each payer withdraws their own share. Nobody can withdraw for anyone else, and
              refunds have no time limit. At the exact deadline second the pot already counts as expired.
            </li>
            <li>There are no fees, no pausing by us, no upgrades and no gasless mode. Every transaction costs a little tQDAY for gas.</li>
            <li>Limits: 2 to 100 seats, a deadline 10 minutes to 30 days ahead, a title of at most 64 bytes.</li>
          </ol>
        </section>

        <section id="paying">
          <h2>Paying</h2>
          <p>
            Paying takes two transactions. First you approve SplitPot to take exactly one share of tUSD8, never an unlimited amount. Then you pay.
            SplitPot only ever takes tokens from the address that calls it. If a pot fills or expires after you approved but before you paid, the
            Pot page offers to set the approval back to 0.
          </p>
          <p>Every transaction is simulated before your wallet opens, so a payment that would fail is explained instead of sent.</p>
        </section>

        <section id="trust">
          <h2>What you trust</h2>
          <ul>
            <li>
              <strong>The tUSD8 issuer.</strong> tUSD8 is a USDC-style test token. Its issuer can pause every transfer, blacklist addresses and upgrade
              the token contract. A pause or a blacklisting can stop a payment, a payout or a refund. SplitPot can&apos;t prevent that; it only makes
              sure each payer can still withdraw once the token works again.
            </li>
            <li>
              <strong>The payee address.</strong> Anyone can create a pot with any payee and any title. Check the payee address with the person who
              should be paid before you pay.
            </li>
            <li>
              <strong>Tokens sent directly are lost.</strong> Only pay through a pot. Tokens sent straight to the SplitPot contract are not linked to
              any pot and can&apos;t be recovered.
            </li>
            <li>
              <strong>It&apos;s a testnet.</strong> tQDAY and tUSD8 have no real value. The contract hasn&apos;t had an external audit.
            </li>
          </ul>
        </section>

        <section id="contract">
          <h2>The contract</h2>
          <table className="data docs-table">
            <tbody>
              {networks.map((n) => (
                <tr key={n.key}>
                  <th scope="row">SplitPot ({n.label})</th>
                  <td>
                    {n.splitPot ? (
                      n.hasExplorer ? (
                        <a className="mono wrap" href={addressUrl(n.splitPot)} target="_blank" rel="noreferrer">
                          {n.splitPot}
                        </a>
                      ) : (
                        <code className="wrap">{n.splitPot}</code>
                      )
                    ) : (
                      "not deployed yet"
                    )}
                  </td>
                </tr>
              ))}
              <tr>
                <th scope="row">tUSD8</th>
                <td>
                  <a className="mono wrap" href={addressUrl(TUSD8_ADDRESS)} target="_blank" rel="noreferrer">
                    {TUSD8_ADDRESS}
                  </a>
                </td>
              </tr>
              <tr>
                <th scope="row">Source</th>
                <td>
                  {sourceUrl ? (
                    <a href={sourceUrl} target="_blank" rel="noreferrer">
                      SplitPot.sol{sourceCommit ? ` at commit ${sourceCommit.slice(0, 7)}` : ""}
                    </a>
                  ) : (
                    "contracts/src/SplitPot.sol in this repository"
                  )}
                </td>
              </tr>
              <tr>
                <th scope="row">Chain</th>
                <td>QDay Aevum testnet, chain ID 44005, Shanghai EVM</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section id="credits">
          <h2>Credits and licenses</h2>
          <p>SplitPot is open source under the MIT license.</p>
          <p>
            It is based on the{" "}
            <a href="https://github.com/qday-io/aevum-starter-kit" target="_blank" rel="noreferrer">
              Aevum Starter Kit
            </a>{" "}
            by PQA Labs (MIT), at commit{" "}
            <a href={KIT_COMMIT} target="_blank" rel="noreferrer">
              e87bcff
            </a>
            . From the kit come the Foundry setup, the Shanghai check, the Makefile, the CI workflow, the chain config and the web app&apos;s wallet
            and network plumbing.
          </p>
          <p>
            It also uses OpenZeppelin Contracts (MIT), forge-std (MIT or Apache-2.0), Next.js, React, wagmi, viem, RainbowKit and TanStack Query
            (all MIT). The full list is in NOTICE.md in the repository.
          </p>
        </section>
      </div>
    </main>
  );
}
