// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {StdInvariant} from "forge-std/StdInvariant.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SplitPot} from "../../src/SplitPot.sol";
import {MockFiatToken} from "../mocks/MockFiatToken.sol";

/// @notice Random actor for the invariant tests. It creates pots, pays, refunds, warps time and
///         donates tokens, and keeps a ghost record of every payout so I-4 can check it.
contract SplitPotHandler is Test {
    uint256 public constant MAX_POTS = 15;
    uint256 public constant ACTOR_COUNT = 6;

    SplitPot public immutable split;
    MockFiatToken public immutable token;

    address[] public actors;

    /// @dev Ghost state: how many times a pot paid its payee, and how much the payee received.
    mapping(uint256 potId => uint256) public payoutCount;
    mapping(uint256 potId => uint256) public payoutAmount;

    uint256 public completedPots;
    uint256 public refundsMade;

    /// @dev Ghost state: how many payments or refunds moved a different amount than the rules say.
    uint256 public wrongTransfers;

    constructor(SplitPot split_, MockFiatToken token_) {
        split = split_;
        token = token_;
        for (uint256 i; i < ACTOR_COUNT; ++i) {
            address actor = makeAddr(string.concat("actor", vm.toString(i)));
            actors.push(actor);
            token.mint(actor, type(uint128).max);
            vm.prank(actor);
            token.approve(address(split_), type(uint256).max);
        }
    }

    // ---------------------------------------------------------------- handler actions

    function createPot(uint256 payeeSeed, uint256 shareSeed, uint256 seatsSeed, uint256 durationSeed)
        external
    {
        if (split.potCount() >= MAX_POTS) return;
        address payee = actors[bound(payeeSeed, 0, ACTOR_COUNT - 1)];
        uint128 share = uint128(bound(shareSeed, 1, 50e6));
        // One more seat than there are actors on purpose: that pot can never fill, so it expires.
        uint32 seats = uint32(bound(seatsSeed, 2, ACTOR_COUNT + 1));
        uint64 deadline =
            uint64(block.timestamp + bound(durationSeed, split.MIN_DURATION(), split.MAX_DURATION()));
        address creator = actors[bound(payeeSeed >> 8, 0, ACTOR_COUNT - 1)];
        vm.prank(creator);
        split.createPot(payee, share, seats, deadline, "invariant pot");
    }

    /// @dev Only valid payments: an open pot and an actor that hasn't paid yet.
    function pay(uint256 potSeed, uint256 actorSeed) external {
        uint256 count = split.potCount();
        if (count == 0) return;
        uint256 potId = bound(potSeed, 1, count);
        address actor = actors[bound(actorSeed, 0, ACTOR_COUNT - 1)];
        if (split.stateOf(potId) != SplitPot.State.Open || split.hasPaid(potId, actor)) return;
        _pay(potId, actor);
    }

    /// @dev Any pot, any actor, any state. Most calls revert, and the invariants must still hold.
    function payAny(uint256 potSeed, uint256 actorSeed) external {
        uint256 count = split.potCount();
        if (count == 0) return;
        _pay(bound(potSeed, 1, count), actors[bound(actorSeed, 0, ACTOR_COUNT - 1)]);
    }

    /// @dev Only valid refunds: an expired pot, a payer that hasn't been refunded yet.
    function refund(uint256 potSeed, uint256 actorSeed) external {
        uint256 count = split.potCount();
        if (count == 0) return;
        uint256 potId = bound(potSeed, 1, count);
        address actor = actors[bound(actorSeed, 0, ACTOR_COUNT - 1)];
        if (
            split.stateOf(potId) != SplitPot.State.Expired || !split.hasPaid(potId, actor)
                || split.hasRefunded(potId, actor)
        ) return;
        _refund(potId, actor);
    }

    /// @dev Any pot, any actor, any state.
    function refundAny(uint256 potSeed, uint256 actorSeed) external {
        uint256 count = split.potCount();
        if (count == 0) return;
        _refund(bound(potSeed, 1, count), actors[bound(actorSeed, 0, ACTOR_COUNT - 1)]);
    }

    function warp(uint256 secondsForward) external {
        vm.warp(block.timestamp + bound(secondsForward, 1, 2 days));
    }

    /// @dev Tokens sent straight to the contract, by minting to it or by transferring from an actor.
    function donate(uint256 amountSeed, uint256 actorSeed, bool mintDirectly) external {
        uint256 amount = bound(amountSeed, 1, 100e6);
        if (mintDirectly) {
            token.mint(address(split), amount);
        } else {
            vm.prank(actors[bound(actorSeed, 0, ACTOR_COUNT - 1)]);
            token.transfer(address(split), amount);
        }
    }

    // ---------------------------------------------------------------- internals

    function _pay(uint256 potId, address actor) internal {
        SplitPot.PotView memory before_ = split.getPot(potId);
        uint256 payeeBefore = token.balanceOf(before_.payee);
        uint256 contractBefore = token.balanceOf(address(split));
        uint256 actorBefore = token.balanceOf(actor);

        vm.prank(actor);
        try split.pay(potId) {}
        catch {
            return;
        }

        bool filled = !before_.completed && split.getPot(potId).completed;
        uint256 total = filled ? before_.total : 0;

        // The contract gains one share, and pays the total out if this payment filled the pot.
        _expectChange(token.balanceOf(address(split)), contractBefore, int256(before_.share) - int256(total));
        // The payer loses one share, and gets the total back if they are also the payee.
        _expectChange(
            token.balanceOf(actor),
            actorBefore,
            -int256(before_.share) + (actor == before_.payee ? int256(total) : int256(0))
        );

        if (filled) {
            // If the payer is the payee, their own share left their balance in the same call.
            uint256 received = token.balanceOf(before_.payee) - payeeBefore;
            if (actor == before_.payee) received += before_.share;
            ++payoutCount[potId];
            payoutAmount[potId] += received;
            ++completedPots;
        }
    }

    function _refund(uint256 potId, address actor) internal {
        uint256 share = split.getPot(potId).share;
        uint256 contractBefore = token.balanceOf(address(split));
        uint256 actorBefore = token.balanceOf(actor);

        vm.prank(actor);
        try split.refund(potId) {}
        catch {
            return;
        }

        ++refundsMade;
        _expectChange(token.balanceOf(address(split)), contractBefore, -int256(share));
        _expectChange(token.balanceOf(actor), actorBefore, int256(share));
    }

    /// @dev Counts a transfer whose balance change is not exactly what the rules say it should be.
    function _expectChange(uint256 afterBalance, uint256 beforeBalance, int256 expected) internal {
        if (int256(afterBalance) - int256(beforeBalance) != expected) ++wrongTransfers;
    }
}

/// @notice Invariants I-1 to I-4 from DESIGN.md, an extra check I-5 on every transfer, and scripted
///         checks that the handler's ghost accounting itself is right.
contract SplitPotInvariantTest is StdInvariant, Test {
    uint256 constant T0 = 1_800_000_000;

    MockFiatToken token;
    SplitPot split;
    SplitPotHandler handler;

    function setUp() public {
        vm.warp(T0);
        token = new MockFiatToken();
        split = new SplitPot(IERC20(address(token)));
        handler = new SplitPotHandler(split, token);

        targetContract(address(handler));
    }

    // ---------------------------------------------------------------- I-1 to I-4

    /// I-1: the contract always holds at least what it owes.
    function invariant_I1_contractHoldsWhatItOwes() public view {
        assertGe(token.balanceOf(address(split)), split.totalHeld(), "I-1: balance below totalHeld");
    }

    /// I-2: totalHeld is share x (payers - refunded payers), summed over pots that aren't completed.
    function invariant_I2_totalHeldMatchesUnsettledPots() public view {
        uint256 expected;
        uint256 count = split.potCount();
        for (uint256 id = 1; id <= count; ++id) {
            SplitPot.PotView memory pot = split.getPot(id);
            if (pot.completed) continue;
            (address[] memory payers, bool[] memory refunded) = split.getPayers(id);
            uint256 stillHeld;
            for (uint256 i; i < payers.length; ++i) {
                if (!refunded[i]) ++stillHeld;
            }
            expected += pot.share * stillHeld;
        }
        assertEq(split.totalHeld(), expected, "I-2: totalHeld does not match unsettled pots");
    }

    /// I-3: a pot never has more payers than seats, and it is completed exactly when it is full.
    ///      Also: every listed payer is flagged as paid, and nobody is listed twice.
    function invariant_I3_seatsAndCompletion() public view {
        uint256 count = split.potCount();
        for (uint256 id = 1; id <= count; ++id) {
            SplitPot.PotView memory pot = split.getPot(id);
            (address[] memory payers,) = split.getPayers(id);
            assertLe(payers.length, pot.seats, "I-3: more payers than seats");
            assertEq(pot.paidCount, payers.length, "I-3: paidCount differs from the payer list");
            assertEq(pot.completed, payers.length == pot.seats, "I-3: completed differs from full");
            for (uint256 i; i < payers.length; ++i) {
                assertTrue(split.hasPaid(id, payers[i]), "I-3: listed payer not flagged as paid");
                for (uint256 j = i + 1; j < payers.length; ++j) {
                    assertTrue(payers[i] != payers[j], "I-3: payer listed twice");
                }
            }
        }
    }

    /// I-4: a completed pot paid its payee exactly share x seats, exactly once. A pot that isn't
    ///      completed never paid its payee.
    function invariant_I4_completedPotsPaidPayeeExactlyOnce() public view {
        uint256 count = split.potCount();
        for (uint256 id = 1; id <= count; ++id) {
            SplitPot.PotView memory pot = split.getPot(id);
            if (pot.completed) {
                assertEq(handler.payoutCount(id), 1, "I-4: payout count is not 1");
                assertEq(handler.payoutAmount(id), pot.share * pot.seats, "I-4: payout is not share x seats");
            } else {
                assertEq(handler.payoutCount(id), 0, "I-4: payout from a pot that isn't completed");
                assertEq(handler.payoutAmount(id), 0, "I-4: payout amount from a pot that isn't completed");
            }
        }
    }

    /// I-5 (extra, not in DESIGN.md): every successful `pay` and `refund` moved exactly the right
    ///      amount of tokens, for both the contract and the caller. I-1 can't see an over-refund
    ///      while donations or other pots' money cover it, so this checks each transfer itself.
    function invariant_I5_everyTransferWasExact() public view {
        assertEq(handler.wrongTransfers(), 0, "I-5: a payment or refund moved the wrong amount");
    }

    // ---------------------------------------------------------------- handler sanity

    /// The ghost accounting records a payout when a pot fills, including when the payee is also a payer.
    function test_handler_recordsPayout() public {
        handler.createPot(0, 5e6, 3, 1 days); // payee actor0, share 5e6, 3 seats
        assertEq(split.potCount(), 1);
        SplitPot.PotView memory pot = split.getPot(1);
        assertEq(pot.share, 5e6);
        assertEq(pot.seats, 3);

        handler.pay(0, 0); // actor0 is the payee and pays too
        handler.pay(0, 1);
        assertEq(handler.payoutCount(1), 0);
        handler.pay(0, 2);

        assertEq(handler.payoutCount(1), 1);
        assertEq(handler.payoutAmount(1), 15e6);
        assertEq(handler.completedPots(), 1);
        assertEq(handler.wrongTransfers(), 0);

        // A completed pot can't be paid again, and the ghost record doesn't change.
        handler.payAny(0, 3);
        assertEq(handler.payoutCount(1), 1);
        assertEq(handler.payoutAmount(1), 15e6);
    }

    /// The handler can drive a pot to expiry and refund it, and the invariants hold afterwards.
    function test_handler_refundsExpiredPot() public {
        handler.createPot(1, 5e6, 3, 1 days); // payee actor1, 3 seats
        handler.pay(0, 0);
        handler.pay(0, 1);
        handler.warp(2 days);
        assertEq(uint8(split.stateOf(1)), uint8(SplitPot.State.Expired));

        handler.refund(0, 0);
        handler.refund(0, 1);
        assertEq(handler.refundsMade(), 2);
        assertEq(split.totalHeld(), 0);

        invariant_I1_contractHoldsWhatItOwes();
        invariant_I2_totalHeldMatchesUnsettledPots();
        invariant_I3_seatsAndCompletion();
        invariant_I4_completedPotsPaidPayeeExactlyOnce();
        invariant_I5_everyTransferWasExact();
    }

    /// Donations raise the contract's balance without touching what it owes.
    function test_handler_donationsDoNotChangeTotalHeld() public {
        handler.createPot(1, 5e6, 3, 1 days);
        handler.pay(0, 0);
        uint256 held = split.totalHeld();
        handler.donate(10e6, 0, true);
        handler.donate(10e6, 1, false);
        assertEq(split.totalHeld(), held);
        assertGt(token.balanceOf(address(split)), held);
        invariant_I1_contractHoldsWhatItOwes();
        invariant_I2_totalHeldMatchesUnsettledPots();
    }
}
