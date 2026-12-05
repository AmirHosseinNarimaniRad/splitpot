// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
// The storage-based guard. Not ReentrancyGuardTransient: TSTORE/TLOAD don't exist on Shanghai.
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title SplitPot
/// @notice A group checkout. A pot has a payee, an equal share, a number of seats and a deadline,
///         all fixed at creation. Each address pays one share, once. The payment that fills the
///         last seat sends the total to the payee in the same transaction. If the deadline passes
///         before the pot is full, each payer withdraws their own share.
/// @dev No owner, no fees, no edits, no upgrades. State-changing functions contain no loops.
///      Nothing depends on `token.balanceOf(address(this))`, so tokens sent here directly can't
///      change any pot. They can't be recovered either. See DESIGN.md.
contract SplitPot is ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum State {
        Open,
        Completed,
        Expired
    }

    struct Pot {
        address payee; // slot 0
        uint64 deadline; // slot 0
        uint32 seats; // slot 0
        uint128 share; // slot 1
        bool completed; // slot 1
        string title;
        address[] payers;
    }

    /// @notice Everything the Pot page needs in one call.
    struct PotView {
        address payee;
        uint256 share;
        uint32 seats;
        uint64 deadline;
        uint32 paidCount;
        bool completed;
        State state;
        uint256 total;
        string title;
    }

    uint32 public constant MIN_SEATS = 2;
    uint32 public constant MAX_SEATS = 100;
    uint64 public constant MIN_DURATION = 10 minutes;
    uint64 public constant MAX_DURATION = 30 days;
    uint256 public constant MAX_TITLE_BYTES = 64;

    IERC20 public immutable token;

    /// @notice Pot ids are 1..potCount. 0 is never a pot.
    uint256 public potCount;

    /// @notice What the contract owes: shares paid in and not yet paid out or refunded.
    uint256 public totalHeld;

    mapping(uint256 potId => Pot) private _pots;
    mapping(uint256 potId => mapping(address payer => bool)) public hasPaid;
    mapping(uint256 potId => mapping(address payer => bool)) public hasRefunded;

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

    error ZeroToken();
    error PotNotFound(uint256 potId);
    error InvalidPayee();
    error InvalidShare();
    error InvalidSeats();
    error InvalidDeadline();
    error TitleTooLong();
    error NotOpen(uint256 potId);
    error AlreadyPaid(uint256 potId);
    error NotExpired(uint256 potId);
    error NotPayer(uint256 potId);
    error AlreadyRefunded(uint256 potId);

    constructor(IERC20 token_) {
        if (address(token_) == address(0)) revert ZeroToken();
        token = token_;
    }

    // ---------------------------------------------------------------- state-changing

    /// @notice Create a pot. Moves no tokens.
    /// @param payee Receives `share * seats` when the last seat is paid.
    /// @param share What each payer pays, in token base units (tUSD8 has 6 decimals).
    /// @param seats How many payers, MIN_SEATS..MAX_SEATS.
    /// @param deadline Unix time. Paying works before it; refunds work from it on.
    /// @param title Up to MAX_TITLE_BYTES bytes, shown as plain text.
    function createPot(address payee, uint128 share, uint32 seats, uint64 deadline, string calldata title)
        external
        returns (uint256 potId)
    {
        if (payee == address(0) || payee == address(this) || payee == address(token)) revert InvalidPayee();
        if (share == 0) revert InvalidShare();
        if (seats < MIN_SEATS || seats > MAX_SEATS) revert InvalidSeats();
        // forge-lint: disable-next-line(block-timestamp) -- the deadline is a timestamp by design; see DESIGN.md 5.5
        if (deadline < block.timestamp + MIN_DURATION || deadline > block.timestamp + MAX_DURATION) {
            revert InvalidDeadline();
        }
        if (bytes(title).length > MAX_TITLE_BYTES) revert TitleTooLong();

        potId = ++potCount;
        Pot storage pot = _pots[potId];
        pot.payee = payee;
        pot.deadline = deadline;
        pot.seats = seats;
        pot.share = share;
        pot.title = title;

        emit PotCreated(potId, msg.sender, payee, share, seats, deadline, title);
    }

    /// @notice Pay one share into an open pot. Approve `share` to this contract first.
    ///         If this fills the last seat, the total goes to the payee in this transaction.
    function pay(uint256 potId) external nonReentrant {
        Pot storage pot = _existing(potId);
        // forge-lint: disable-next-line(block-timestamp) -- the deadline is a timestamp by design; see DESIGN.md 5.5
        if (pot.completed || block.timestamp >= pot.deadline) revert NotOpen(potId);
        if (hasPaid[potId][msg.sender]) revert AlreadyPaid(potId);

        uint256 share = pot.share;
        hasPaid[potId][msg.sender] = true;
        pot.payers.push(msg.sender); // at most `seats` entries: the pot closes when it's full
        // forge-lint: disable-next-line(unsafe-typecast) -- safe: payers.length <= MAX_SEATS (100)
        uint32 paidCount = uint32(pot.payers.length);
        totalHeld += share;
        emit Paid(potId, msg.sender, paidCount);

        bool full = paidCount == pot.seats;
        uint256 total = full ? share * pot.seats : 0;
        if (full) {
            pot.completed = true;
            totalHeld -= total;
            emit Completed(potId, pot.payee, total);
        }

        token.safeTransferFrom(msg.sender, address(this), share);
        if (full) token.safeTransfer(pot.payee, total);
    }

    /// @notice After the deadline of a pot that didn't fill, take your own share back.
    function refund(uint256 potId) external nonReentrant {
        Pot storage pot = _existing(potId);
        // forge-lint: disable-next-line(block-timestamp) -- the deadline is a timestamp by design; see DESIGN.md 5.5
        if (pot.completed || block.timestamp < pot.deadline) revert NotExpired(potId);
        if (!hasPaid[potId][msg.sender]) revert NotPayer(potId);
        if (hasRefunded[potId][msg.sender]) revert AlreadyRefunded(potId);

        uint256 share = pot.share;
        hasRefunded[potId][msg.sender] = true;
        totalHeld -= share;
        emit Refunded(potId, msg.sender, share);

        token.safeTransfer(msg.sender, share);
    }

    // ---------------------------------------------------------------- views

    function stateOf(uint256 potId) public view returns (State) {
        Pot storage pot = _existing(potId);
        if (pot.completed) return State.Completed;
        // forge-lint: disable-next-line(block-timestamp) -- the deadline is a timestamp by design; see DESIGN.md 5.5
        if (block.timestamp >= pot.deadline) return State.Expired;
        return State.Open;
    }

    function getPot(uint256 potId) external view returns (PotView memory v) {
        Pot storage pot = _existing(potId);
        v.payee = pot.payee;
        v.share = pot.share;
        v.seats = pot.seats;
        v.deadline = pot.deadline;
        // forge-lint: disable-next-line(unsafe-typecast) -- safe: payers.length <= MAX_SEATS (100)
        v.paidCount = uint32(pot.payers.length);
        v.completed = pot.completed;
        v.state = stateOf(potId);
        v.total = uint256(pot.share) * pot.seats;
        v.title = pot.title;
    }

    /// @notice Every payer in payment order, and whether each one has been refunded.
    ///         At most MAX_SEATS entries.
    function getPayers(uint256 potId)
        external
        view
        returns (address[] memory payers, bool[] memory refunded)
    {
        payers = _existing(potId).payers;
        refunded = new bool[](payers.length);
        for (uint256 i; i < payers.length; ++i) {
            refunded[i] = hasRefunded[potId][payers[i]];
        }
    }

    function _existing(uint256 potId) private view returns (Pot storage pot) {
        if (potId == 0 || potId > potCount) revert PotNotFound(potId);
        pot = _pots[potId];
    }
}
