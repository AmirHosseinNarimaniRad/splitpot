// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, Vm} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {SplitPot} from "../src/SplitPot.sol";
import {MockFiatToken} from "./mocks/MockFiatToken.sol";
import {ReentrantToken} from "./mocks/ReentrantToken.sol";

/// @notice Unit tests. IDs (U-xx, Z-x) match the test list in DESIGN.md.
contract SplitPotTest is Test {
    uint256 constant T0 = 1_800_000_000;
    uint128 constant SHARE = 5e6; // 5 tokens, 6 decimals
    uint32 constant SEATS = 3;
    string constant TITLE = "Team dinner";

    MockFiatToken token;
    SplitPot split;

    address creator = makeAddr("creator");
    address payee = makeAddr("payee");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address carol = makeAddr("carol");
    address dave = makeAddr("dave");

    uint64 deadline;

    event PotCreated(
        uint256 indexed potId,
        address indexed creator,
        address indexed payee,
        uint256 share,
        uint32 seats,
        uint64 deadline,
        string title
    );
    event Paid(uint256 indexed potId, address indexed payer, uint32 paidCount);
    event Completed(uint256 indexed potId, address indexed payee, uint256 total);
    event Refunded(uint256 indexed potId, address indexed payer, uint256 amount);

    function setUp() public {
        vm.warp(T0);
        deadline = uint64(T0 + 1 days);
        token = new MockFiatToken();
        split = new SplitPot(IERC20(address(token)));
        address[4] memory people = [alice, bob, carol, dave];
        for (uint256 i; i < people.length; ++i) {
            _fund(people[i]);
        }
        _fund(payee);
    }

    // ---------------------------------------------------------------- helpers

    function _fund(address who) internal {
        token.mint(who, 1_000e6);
        vm.prank(who);
        token.approve(address(split), type(uint256).max);
    }

    function _create() internal returns (uint256) {
        vm.prank(creator);
        return split.createPot(payee, SHARE, SEATS, deadline, TITLE);
    }

    function _pay(address who, uint256 id) internal {
        vm.prank(who);
        split.pay(id);
    }

    function _refund(address who, uint256 id) internal {
        vm.prank(who);
        split.refund(id);
    }

    function _paidCount(uint256 id) internal view returns (uint32) {
        return split.getPot(id).paidCount;
    }

    // ---------------------------------------------------------------- constructor

    function test_constructor_rejectsZeroToken() public {
        vm.expectRevert(SplitPot.ZeroToken.selector);
        new SplitPot(IERC20(address(0)));
    }

    // ---------------------------------------------------------------- U-0x: creating a pot

    function test_U01_createStoresPot() public {
        vm.expectEmit(true, true, true, true, address(split));
        emit PotCreated(1, creator, payee, SHARE, SEATS, deadline, TITLE);
        uint256 id = _create();

        assertEq(id, 1);
        assertEq(split.potCount(), 1);
        SplitPot.PotView memory v = split.getPot(id);
        assertEq(v.payee, payee);
        assertEq(v.share, SHARE);
        assertEq(v.seats, SEATS);
        assertEq(v.deadline, deadline);
        assertEq(v.paidCount, 0);
        assertFalse(v.completed);
        assertEq(uint8(v.state), uint8(SplitPot.State.Open));
        assertEq(v.total, uint256(SHARE) * SEATS);
        assertEq(v.title, TITLE);
        assertEq(_create(), 2);
    }

    function test_U02_rejectsInvalidPayee() public {
        address[3] memory bad = [address(0), address(split), address(token)];
        for (uint256 i; i < bad.length; ++i) {
            vm.expectRevert(SplitPot.InvalidPayee.selector);
            split.createPot(bad[i], SHARE, SEATS, deadline, TITLE);
        }
    }

    function test_U03_titleLimit() public {
        string memory ok = "0123456789012345678901234567890123456789012345678901234567890123"; // 64 bytes
        uint256 id = split.createPot(payee, SHARE, SEATS, deadline, ok);
        assertEq(split.getPot(id).title, ok);

        vm.expectRevert(SplitPot.TitleTooLong.selector);
        split.createPot(payee, SHARE, SEATS, deadline, string.concat(ok, "4"));

        uint256 empty = split.createPot(payee, SHARE, SEATS, deadline, "");
        assertEq(split.getPot(empty).title, "");
    }

    function test_U04_rejectsZeroShare() public {
        vm.expectRevert(SplitPot.InvalidShare.selector);
        split.createPot(payee, 0, SEATS, deadline, TITLE);
    }

    function test_U05_seatLimits() public {
        uint32[3] memory bad = [uint32(0), 1, 101];
        for (uint256 i; i < bad.length; ++i) {
            vm.expectRevert(SplitPot.InvalidSeats.selector);
            split.createPot(payee, SHARE, bad[i], deadline, TITLE);
        }
        split.createPot(payee, SHARE, 2, deadline, TITLE);
        split.createPot(payee, SHARE, 100, deadline, TITLE);
    }

    function test_U06_minimumDuration() public {
        uint64 min = uint64(block.timestamp) + split.MIN_DURATION();
        vm.expectRevert(SplitPot.InvalidDeadline.selector);
        split.createPot(payee, SHARE, SEATS, min - 1, TITLE);
        split.createPot(payee, SHARE, SEATS, min, TITLE);

        vm.expectRevert(SplitPot.InvalidDeadline.selector);
        split.createPot(payee, SHARE, SEATS, uint64(block.timestamp), TITLE);
        vm.expectRevert(SplitPot.InvalidDeadline.selector);
        split.createPot(payee, SHARE, SEATS, uint64(block.timestamp) - 1, TITLE);
    }

    function test_U07_maximumDuration() public {
        uint64 max = uint64(block.timestamp) + split.MAX_DURATION();
        vm.expectRevert(SplitPot.InvalidDeadline.selector);
        split.createPot(payee, SHARE, SEATS, max + 1, TITLE);
        split.createPot(payee, SHARE, SEATS, max, TITLE);
    }

    function test_U08_createMovesNoTokens() public {
        uint256 before = token.balanceOf(creator);
        _create();
        assertEq(token.balanceOf(address(split)), 0);
        assertEq(token.balanceOf(creator), before);
        assertEq(split.totalHeld(), 0);
    }

    function test_U09_unknownPotReverts() public {
        _create();
        uint256[2] memory ids = [uint256(0), 2];
        for (uint256 i; i < ids.length; ++i) {
            uint256 id = ids[i];
            bytes memory err = abi.encodeWithSelector(SplitPot.PotNotFound.selector, id);
            vm.expectRevert(err);
            split.pay(id);
            vm.expectRevert(err);
            split.refund(id);
            vm.expectRevert(err);
            split.getPot(id);
            vm.expectRevert(err);
            split.stateOf(id);
            vm.expectRevert(err);
            split.getPayers(id);
        }
    }

    // ---------------------------------------------------------------- U-1x: paying

    function test_U10_payTakesOneShare() public {
        uint256 id = _create();
        uint256 before = token.balanceOf(alice);

        vm.expectEmit(true, true, false, true, address(split));
        emit Paid(id, alice, 1);
        _pay(alice, id);

        assertEq(token.balanceOf(alice), before - SHARE);
        assertEq(token.balanceOf(address(split)), SHARE);
        assertTrue(split.hasPaid(id, alice));
        assertEq(_paidCount(id), 1);
        assertEq(split.totalHeld(), SHARE);
        assertEq(uint8(split.stateOf(id)), uint8(SplitPot.State.Open));
    }

    function test_U11_cannotPayTwice() public {
        uint256 id = _create();
        _pay(alice, id);
        vm.expectRevert(abi.encodeWithSelector(SplitPot.AlreadyPaid.selector, id));
        _pay(alice, id);
    }

    function test_U12_payOneSecondBeforeDeadline() public {
        uint256 id = _create();
        vm.warp(deadline - 1);
        _pay(alice, id);
        assertEq(_paidCount(id), 1);
    }

    function test_U13_payAtDeadlineReverts() public {
        uint256 id = _create();
        vm.warp(deadline);
        vm.expectRevert(abi.encodeWithSelector(SplitPot.NotOpen.selector, id));
        _pay(alice, id);
        assertEq(uint8(split.stateOf(id)), uint8(SplitPot.State.Expired));
    }

    function test_U14_payAfterDeadlineReverts() public {
        uint256 id = _create();
        vm.warp(deadline + 1);
        vm.expectRevert(abi.encodeWithSelector(SplitPot.NotOpen.selector, id));
        _pay(alice, id);
    }

    function test_U15_payAfterCompletionReverts() public {
        uint256 id = _create();
        _pay(alice, id);
        _pay(bob, id);
        _pay(carol, id);
        uint256 before = token.balanceOf(dave);
        vm.expectRevert(abi.encodeWithSelector(SplitPot.NotOpen.selector, id));
        _pay(dave, id);
        assertEq(token.balanceOf(dave), before);
    }

    function test_U16_payeeCanPayOwnPot() public {
        uint256 id = _create();
        _pay(payee, id);
        assertTrue(split.hasPaid(id, payee));
    }

    function test_U17_lastPaymentPaysPayeeInSameTransaction() public {
        uint256 id = _create();
        _pay(alice, id);
        _pay(bob, id);
        uint256 payeeBefore = token.balanceOf(payee);
        uint256 total = uint256(SHARE) * SEATS;

        vm.recordLogs();
        _pay(carol, id);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        // Order: Paid, Completed, then the token's two Transfer events.
        assertEq(logs[0].topics[0], Paid.selector);
        assertEq(abi.decode(logs[0].data, (uint32)), SEATS);
        assertEq(logs[1].topics[0], Completed.selector);
        assertEq(abi.decode(logs[1].data, (uint256)), total);
        assertEq(logs[1].topics[2], bytes32(uint256(uint160(payee))));

        assertEq(token.balanceOf(payee), payeeBefore + total);
        assertEq(token.balanceOf(address(split)), 0);
        assertEq(split.totalHeld(), 0);
        SplitPot.PotView memory v = split.getPot(id);
        assertTrue(v.completed);
        assertEq(uint8(v.state), uint8(SplitPot.State.Completed));
        assertEq(v.paidCount, SEATS);
    }

    function test_U18_notEnoughAllowanceOrBalanceReverts() public {
        uint256 id = _create();
        address poor = makeAddr("poor");
        vm.prank(poor);
        token.approve(address(split), SHARE);
        vm.expectRevert(); // ERC20InsufficientBalance
        _pay(poor, id);

        address stingy = makeAddr("stingy");
        token.mint(stingy, SHARE);
        vm.prank(stingy);
        token.approve(address(split), SHARE - 1);
        vm.expectRevert(); // ERC20InsufficientAllowance
        _pay(stingy, id);

        assertEq(_paidCount(id), 0);
        assertFalse(split.hasPaid(id, poor));
        assertFalse(split.hasPaid(id, stingy));
        assertEq(split.totalHeld(), 0);
    }

    function test_U19_potsAreIndependent() public {
        uint256 a = _create();
        address otherPayee = makeAddr("otherPayee");
        uint256 b = split.createPot(otherPayee, 7e6, 2, deadline, "Other");

        _pay(alice, a);
        _pay(alice, b);
        _pay(bob, b); // completes b

        assertEq(token.balanceOf(otherPayee), 14e6);
        assertEq(_paidCount(a), 1);
        assertEq(uint8(split.stateOf(a)), uint8(SplitPot.State.Open));
        assertEq(split.totalHeld(), SHARE);
        assertFalse(split.hasPaid(a, bob));
    }

    // ---------------------------------------------------------------- U-2x: token failures

    function test_U20_blacklistedPayeeBlocksOnlyTheLastPayment() public {
        uint256 id = _create();
        _pay(alice, id);
        _pay(bob, id);
        token.setBlacklisted(payee, true);

        uint256 before = token.balanceOf(carol);
        vm.expectRevert(abi.encodeWithSelector(MockFiatToken.Blacklisted.selector, payee));
        _pay(carol, id);

        assertEq(token.balanceOf(carol), before);
        assertFalse(split.hasPaid(id, carol));
        assertEq(_paidCount(id), SEATS - 1);
        assertEq(uint8(split.stateOf(id)), uint8(SplitPot.State.Open));
        assertEq(split.totalHeld(), 2 * uint256(SHARE));
    }

    function test_U21_blacklistedPayeeThenEveryoneRefunds() public {
        uint256 id = _create();
        _pay(alice, id);
        _pay(bob, id);
        token.setBlacklisted(payee, true);
        vm.expectRevert();
        _pay(carol, id);

        vm.warp(deadline);
        uint256 a = token.balanceOf(alice);
        uint256 b = token.balanceOf(bob);
        _refund(alice, id);
        _refund(bob, id);
        assertEq(token.balanceOf(alice), a + SHARE);
        assertEq(token.balanceOf(bob), b + SHARE);
        assertEq(token.balanceOf(address(split)), 0);
        assertEq(split.totalHeld(), 0);
    }

    function test_U22_pausedTokenFreezesThenRecovers() public {
        uint256 open = _create();
        uint256 expiring = _create();
        _pay(alice, expiring);

        token.setPaused(true);
        vm.expectRevert(MockFiatToken.Paused.selector);
        _pay(bob, open);
        vm.warp(deadline);
        vm.expectRevert(MockFiatToken.Paused.selector);
        _refund(alice, expiring);
        assertFalse(split.hasRefunded(expiring, alice));

        token.setPaused(false);
        _refund(alice, expiring);
        assertTrue(split.hasRefunded(expiring, alice));

        // A pot created after the pause can still be paid.
        uint256 fresh = split.createPot(payee, SHARE, SEATS, uint64(block.timestamp + 1 days), TITLE);
        _pay(bob, fresh);
        assertEq(_paidCount(fresh), 1);
    }

    function test_U23_blacklistedPayerBlocksOnlyTheirOwnRefund() public {
        uint256 id = _create();
        _pay(alice, id);
        _pay(bob, id);
        token.setBlacklisted(alice, true);
        vm.warp(deadline);

        vm.expectRevert(abi.encodeWithSelector(MockFiatToken.Blacklisted.selector, alice));
        _refund(alice, id);
        _refund(bob, id);
        assertTrue(split.hasRefunded(id, bob));
        assertFalse(split.hasRefunded(id, alice));
        assertEq(split.totalHeld(), SHARE);

        token.setBlacklisted(alice, false);
        _refund(alice, id);
        assertEq(split.totalHeld(), 0);
    }

    // ---------------------------------------------------------------- U-3x: donations

    function test_U30_directTransferChangesNothing() public {
        uint256 id = _create();
        _pay(alice, id);
        _pay(bob, id);
        vm.prank(dave);
        token.transfer(address(split), uint256(SHARE) * 10);

        assertEq(_paidCount(id), 2);
        assertEq(uint8(split.stateOf(id)), uint8(SplitPot.State.Open));
        assertEq(split.totalHeld(), 2 * uint256(SHARE));

        vm.warp(deadline);
        uint256 a = token.balanceOf(alice);
        _refund(alice, id);
        assertEq(token.balanceOf(alice), a + SHARE); // exactly one share, not a cut of the donation
        // The donation stays in the contract, owed to nobody.
        assertEq(token.balanceOf(address(split)), uint256(SHARE) * 10 + SHARE);
        assertEq(split.totalHeld(), SHARE);
    }

    function test_U31_nativeTransferReverts() public {
        vm.deal(alice, 1 ether);
        vm.prank(alice);
        (bool ok,) = address(split).call{value: 1}("");
        assertFalse(ok);
    }

    // ---------------------------------------------------------------- U-4x: refunds

    function test_U40_refundBeforeDeadlineReverts() public {
        uint256 id = _create();
        _pay(alice, id);
        vm.warp(deadline - 1);
        vm.expectRevert(abi.encodeWithSelector(SplitPot.NotExpired.selector, id));
        _refund(alice, id);
    }

    function test_U41_refundAtDeadline() public {
        uint256 id = _create();
        _pay(alice, id);
        vm.warp(deadline);
        _refund(alice, id);
        assertTrue(split.hasRefunded(id, alice));
    }

    function test_U42_refundOnCompletedPotReverts() public {
        uint256 id = _create();
        _pay(alice, id);
        _pay(bob, id);
        _pay(carol, id);
        vm.warp(deadline + 1 days);
        vm.expectRevert(abi.encodeWithSelector(SplitPot.NotExpired.selector, id));
        _refund(alice, id);
        assertEq(uint8(split.stateOf(id)), uint8(SplitPot.State.Completed));
    }

    function test_U43_cannotRefundTwice() public {
        uint256 id = _create();
        _pay(alice, id);
        vm.warp(deadline);
        _refund(alice, id);
        vm.expectRevert(abi.encodeWithSelector(SplitPot.AlreadyRefunded.selector, id));
        _refund(alice, id);
    }

    function test_U44_nonPayerCannotRefund() public {
        uint256 id = _create();
        _pay(alice, id);
        vm.warp(deadline);
        vm.expectRevert(abi.encodeWithSelector(SplitPot.NotPayer.selector, id));
        _refund(bob, id);
    }

    function test_U45_refundReturnsExactlyOneShare() public {
        uint256 id = _create();
        _pay(alice, id);
        _pay(bob, id);
        vm.warp(deadline);
        uint256 before = token.balanceOf(alice);

        vm.expectEmit(true, true, false, true, address(split));
        emit Refunded(id, alice, SHARE);
        _refund(alice, id);

        assertEq(token.balanceOf(alice), before + SHARE);
        assertEq(split.totalHeld(), SHARE);
        assertEq(token.balanceOf(address(split)), SHARE);
    }

    function test_U46_refundedPayerCannotPayAgain() public {
        uint256 id = _create();
        _pay(alice, id);
        vm.warp(deadline);
        _refund(alice, id);
        vm.expectRevert(abi.encodeWithSelector(SplitPot.NotOpen.selector, id));
        _pay(alice, id);
    }

    // ---------------------------------------------------------------- U-5x: reentrancy

    function test_U50_reentrantPayReverts() public {
        ReentrantToken evil = new ReentrantToken();
        SplitPot s = new SplitPot(IERC20(address(evil)));
        uint256 id = s.createPot(payee, SHARE, SEATS, deadline, TITLE);
        evil.mint(alice, 100e6);
        vm.prank(alice);
        evil.approve(address(s), type(uint256).max);

        evil.arm(address(s), abi.encodeCall(SplitPot.pay, (id)));
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        vm.prank(alice);
        s.pay(id);
        assertEq(s.getPot(id).paidCount, 0);
        assertEq(evil.balanceOf(alice), 100e6);
    }

    function test_U51_reentrantRefundReverts() public {
        ReentrantToken evil = new ReentrantToken();
        SplitPot s = new SplitPot(IERC20(address(evil)));
        uint256 id = s.createPot(payee, SHARE, SEATS, deadline, TITLE);
        evil.mint(alice, 100e6);
        vm.prank(alice);
        evil.approve(address(s), type(uint256).max);
        vm.prank(alice);
        s.pay(id);
        vm.warp(deadline);

        evil.arm(address(s), abi.encodeCall(SplitPot.refund, (id)));
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        vm.prank(alice);
        s.refund(id);
        assertFalse(s.hasRefunded(id, alice));
        assertEq(evil.balanceOf(address(s)), SHARE);
    }

    // ---------------------------------------------------------------- U-6x: views and stored payers

    function test_U60_payersInOrderWithRefundFlags() public {
        uint256 id = _create();
        _pay(bob, id);
        _pay(alice, id);

        (address[] memory payers, bool[] memory refunded) = split.getPayers(id);
        assertEq(payers.length, 2);
        assertEq(payers[0], bob);
        assertEq(payers[1], alice);
        assertFalse(refunded[0]);
        assertFalse(refunded[1]);

        vm.warp(deadline);
        _refund(alice, id);
        (payers, refunded) = split.getPayers(id);
        assertEq(payers.length, 2); // a refund keeps the payer in the list
        assertFalse(refunded[0]);
        assertTrue(refunded[1]);
    }

    function test_U61_emptyPayerList() public {
        uint256 id = _create();
        (address[] memory payers, bool[] memory refunded) = split.getPayers(id);
        assertEq(payers.length, 0);
        assertEq(refunded.length, 0);
    }

    function test_U62_payerListNeverExceedsSeats() public {
        uint256 id = split.createPot(payee, 1, 100, deadline, "Full house");
        for (uint160 i = 1; i <= 100; ++i) {
            address p = address(i + 1000);
            token.mint(p, 1);
            vm.startPrank(p);
            token.approve(address(split), 1);
            split.pay(id);
            vm.stopPrank();
        }
        (address[] memory payers,) = split.getPayers(id);
        assertEq(payers.length, 100);
        assertEq(token.balanceOf(payee), 1_000e6 + 100);
        vm.expectRevert(abi.encodeWithSelector(SplitPot.NotOpen.selector, id));
        _pay(alice, id);
    }

    function test_U63_stateFollowsTheClock() public {
        uint256 id = _create();
        assertEq(uint8(split.stateOf(id)), uint8(SplitPot.State.Open));
        vm.warp(deadline - 1);
        assertEq(uint8(split.stateOf(id)), uint8(SplitPot.State.Open));
        vm.warp(deadline);
        assertEq(uint8(split.stateOf(id)), uint8(SplitPot.State.Expired));
        assertEq(uint8(split.getPot(id).state), uint8(SplitPot.State.Expired));
    }

    // ---------------------------------------------------------------- Z-x: fuzz

    function testFuzz_Z1_fillingPaysExactTotal(uint128 share, uint32 seats, uint64 duration) public {
        share = uint128(bound(share, 1, 1e18));
        seats = uint32(bound(seats, split.MIN_SEATS(), 20));
        duration = uint64(bound(duration, split.MIN_DURATION(), split.MAX_DURATION()));
        uint256 id = split.createPot(payee, share, seats, uint64(block.timestamp) + duration, TITLE);
        uint256 before = token.balanceOf(payee);

        for (uint160 i = 1; i <= seats; ++i) {
            address p = address(i + 5000);
            token.mint(p, share);
            vm.startPrank(p);
            token.approve(address(split), share);
            split.pay(id);
            vm.stopPrank();
            assertEq(token.balanceOf(p), 0);
        }
        assertEq(token.balanceOf(payee), before + uint256(share) * seats);
        assertEq(token.balanceOf(address(split)), 0);
        assertEq(split.totalHeld(), 0);
    }

    function testFuzz_Z2_everyPayerGetsExactlyOneShareBack(
        uint128 share,
        uint32 seats,
        uint8 paid,
        uint32 late
    ) public {
        share = uint128(bound(share, 1, 1e18));
        seats = uint32(bound(seats, split.MIN_SEATS(), 20));
        paid = uint8(bound(paid, 0, seats - 1));
        uint256 id = split.createPot(payee, share, seats, deadline, TITLE);

        for (uint160 i = 1; i <= paid; ++i) {
            address p = address(i + 9000);
            token.mint(p, share);
            vm.startPrank(p);
            token.approve(address(split), share);
            split.pay(id);
            vm.stopPrank();
        }
        vm.warp(uint256(deadline) + late);
        for (uint160 i = 1; i <= paid; ++i) {
            address p = address(i + 9000);
            vm.prank(p);
            split.refund(id);
            assertEq(token.balanceOf(p), share);
        }
        assertEq(token.balanceOf(address(split)), 0);
        assertEq(split.totalHeld(), 0);
    }
}
