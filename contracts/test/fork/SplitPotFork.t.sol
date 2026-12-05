// SPDX-License-Identifier: MIT
// Fork setup adapted from Aevum Starter Kit (MIT, PQA Labs), contracts/test/fork/AevumFork.t.sol at e87bcff.
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SplitPot} from "../../src/SplitPot.sol";

/// @notice tUSD8's issuer controls (FiatToken v2).
interface IFiatToken is IERC20 {
    function blacklister() external view returns (address);
    function isBlacklisted(address account) external view returns (bool);
    function blacklist(address account) external;
}

/// @notice SplitPot against the REAL tUSD8 on a local fork of Aevum testnet. No funds needed:
///         `deal` and the impersonated blacklister only change the fork, never the testnet.
///         Run with: make test-fork
///         IDs (F-x) match the test list in DESIGN.md.
contract SplitPotForkTest is Test {
    IFiatToken constant TUSD8 = IFiatToken(0x456569838f1d43009A91ebA4263147Afd7233483);
    uint128 constant SHARE = 5e6; // 5 tUSD8
    uint32 constant SEATS = 3;

    SplitPot split;
    address payee = makeAddr("fork-payee");
    address[3] payers = [makeAddr("fork-alice"), makeAddr("fork-bob"), makeAddr("fork-carol")];
    uint64 deadline;

    function setUp() public {
        assertTrue(block.chainid == 44005 || block.chainid == 440050, "run with: make test-fork");
        assertGt(address(TUSD8).code.length, 0, "tUSD8 not found on this fork");
        split = new SplitPot(TUSD8);
        deadline = uint64(block.timestamp + 1 days);
        for (uint256 i; i < payers.length; ++i) {
            deal(address(TUSD8), payers[i], 100e6);
            vm.prank(payers[i]);
            TUSD8.approve(address(split), SHARE); // exactly one share, as the UI does
        }
    }

    function _pay(address who, uint256 id) internal {
        vm.prank(who);
        split.pay(id);
    }

    function test_F1_fillPaysPayeeInRealTusd8() public {
        uint256 id = split.createPot(payee, SHARE, SEATS, deadline, "Fork: fill");
        uint256 before = TUSD8.balanceOf(payee);

        for (uint256 i; i < payers.length; ++i) {
            _pay(payers[i], id);
        }

        assertEq(TUSD8.balanceOf(payee), before + uint256(SHARE) * SEATS);
        assertEq(TUSD8.balanceOf(address(split)), 0);
        assertEq(split.totalHeld(), 0);
        assertEq(uint8(split.stateOf(id)), uint8(SplitPot.State.Completed));
        for (uint256 i; i < payers.length; ++i) {
            assertEq(TUSD8.balanceOf(payers[i]), 100e6 - SHARE);
            assertEq(TUSD8.allowance(payers[i], address(split)), 0);
        }
    }

    function test_F2_expiredPotRefundsInRealTusd8() public {
        uint256 id = split.createPot(payee, SHARE, SEATS, deadline, "Fork: expire");
        _pay(payers[0], id);
        _pay(payers[1], id);

        vm.warp(deadline);
        assertEq(uint8(split.stateOf(id)), uint8(SplitPot.State.Expired));
        for (uint256 i; i < 2; ++i) {
            vm.prank(payers[i]);
            split.refund(id);
            assertEq(TUSD8.balanceOf(payers[i]), 100e6);
        }
        assertEq(TUSD8.balanceOf(address(split)), 0);
        assertEq(split.totalHeld(), 0);
        assertEq(TUSD8.balanceOf(payee), 0);
    }

    function test_F3_blacklistedPayeeBlocksPayoutThenRefundsWork() public {
        uint256 id = split.createPot(payee, SHARE, SEATS, deadline, "Fork: blacklist");
        _pay(payers[0], id);
        _pay(payers[1], id);

        vm.prank(TUSD8.blacklister());
        TUSD8.blacklist(payee);
        assertTrue(TUSD8.isBlacklisted(payee));

        vm.expectRevert(); // tUSD8 refuses the transfer to the payee
        _pay(payers[2], id);
        assertEq(split.getPot(id).paidCount, SEATS - 1);
        assertFalse(split.hasPaid(id, payers[2]));
        assertEq(TUSD8.balanceOf(payers[2]), 100e6);

        vm.warp(deadline);
        for (uint256 i; i < 2; ++i) {
            vm.prank(payers[i]);
            split.refund(id);
            assertEq(TUSD8.balanceOf(payers[i]), 100e6);
        }
        assertEq(TUSD8.balanceOf(address(split)), 0);
        assertEq(TUSD8.balanceOf(payee), 0);
    }
}
