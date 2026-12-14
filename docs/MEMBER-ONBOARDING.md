# Adding a member to an encrypted project

An encrypted project opens only on devices that have verified two things: the people who may sign its membership,
and the project's own signed policy history. Nothing the server says can establish either, so adding someone is an
invitation that both people act on. The app shows whose turn it is, and counts the member as joined only when
their own device has opened the project.

1. **Invite (supervisor).** Project → Members → pick a person. This creates a pending invitation and an
   *invitation code* (`MKTBI1.…`): the supervisor's device-list fingerprint, the project's policy fingerprint and its
   content checkpoint. Share it directly with the intended member over a channel where you can verify each other's identity. The code contains public fingerprints.
2. **Accept (member).** The invitee sees the invitation on Home. Pasting the code verifies the supervisor's device list
   and pins their identity, and remembers the policy fingerprint the project must match. The app then shows a *join
   code* (`MKTBJ1.…`) with the member's own device-list fingerprint.
3. **Verify and add (supervisor).** Pasting the join code verifies the member's device list and pins their identity;
   only then is the membership saved, which signs the new policy and wraps the project key for the member's devices.
4. **Open (member).** Once added, the member's device finds the invited policy inside the project's history, adopts it
   (and the content checkpoint) as its trust anchor, lets the normal sync verify everything after it, and loads its
   key. Only then is the invitation marked *joined*.

`project_invitations` stores who must act next (`invited → accepted → added → joined`, or `declined`/`cancelled`) and the content checkpoint transferred during the invitation. The checkpoint contains digests and revision metadata. The invitee verifies it using the independently shared code. Encrypted projects use the invitation flow for new members. [Checkpoint transfer](../lib/crypto/inviteFlow.ts)

Both people need a trusted device. Open **Encryption and devices** in the user menu to check device status. If either is not, the code step says so and links there.
The invitation also needs the inviter's device to hold a verified content checkpoint for the project; if it does not,
the app asks the inviter to open the project once on that device.

## Trust in the other members (supervisor-delegated, per project)

The new member verifies exactly one person by hand: the inviter, through the invitation code. Everyone else is covered by the
project's signed policy. Each policy a supervisor signs records, for every member, the identity root key and the device
revocation epoch the supervisor had verified. A device that has anchored the project's policy history (the invitation does
that) may therefore use those identities for this project only:

- **Write authority and grants.** `projectAuthorities()`, grant checks and grant creation use, in order, this device's own key,
  a personal pin, then the identity the verified policy vouches for. The server's key for that member must equal it, and the
  member's signed device list must be at or above the recorded revocation epoch (an older list is a rollback and is refused).
  The first accepted list becomes this device's checkpoint, so later lists must extend it.
- **Policy signers.** A later signer with no pin is trusted only through the policy *before* their signature, never their own,
  and the whole chain still has to verify back to the anchor.
- **Unchanged.** Signatures, rollback protection, signed membership changes, and project-key rotation on removal or device
  revocation. A brand-new member is not in any earlier policy, so the supervisor still verifies them with the join code.
- **Completion.** "Joined" is reported only after the same write-authority check every save performs succeeds on the member's device.

Delegation never creates a pin and never applies to another project. The server remains a transport.
