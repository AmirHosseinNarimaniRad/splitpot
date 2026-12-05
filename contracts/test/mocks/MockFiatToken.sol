// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Test-only stand-in for tUSD8's issuer controls: 6 decimals, open minting, and
///         FiatToken-style pause and blacklist. Every transfer reverts while paused, and any
///         transfer from or to a blacklisted address reverts.
contract MockFiatToken is ERC20 {
    bool public paused;
    mapping(address => bool) public isBlacklisted;

    error Paused();
    error Blacklisted(address account);

    constructor() ERC20("Mock Fiat Token", "mFIAT") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function setPaused(bool value) external {
        paused = value;
    }

    function setBlacklisted(address account, bool value) external {
        isBlacklisted[account] = value;
    }

    function _update(address from, address to, uint256 value) internal override {
        if (paused) revert Paused();
        if (isBlacklisted[from]) revert Blacklisted(from);
        if (isBlacklisted[to]) revert Blacklisted(to);
        super._update(from, to, value);
    }
}
