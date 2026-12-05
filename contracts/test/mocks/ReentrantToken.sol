// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Test-only malicious token. Before moving tokens it calls back into `target` with
///         `callbackData` (for example `SplitPot.pay` or `SplitPot.refund`) and bubbles up any revert.
contract ReentrantToken is ERC20 {
    address public target;
    bytes public callbackData;
    bool private _inCallback;

    constructor() ERC20("Reentrant Token", "REENTER") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function arm(address target_, bytes calldata callbackData_) external {
        target = target_;
        callbackData = callbackData_;
    }

    function _update(address from, address to, uint256 value) internal override {
        if (target != address(0) && !_inCallback && from != address(0)) {
            _inCallback = true;
            (bool ok, bytes memory ret) = target.call(callbackData);
            if (!ok) {
                assembly ("memory-safe") {
                    revert(add(ret, 0x20), mload(ret))
                }
            }
            _inCallback = false;
        }
        super._update(from, to, value);
    }
}
