// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "../interfaces/IERC20.sol";

library SafeTransferLib {
    error SafeTransferFailed(address token, address from, address to, uint256 amount);
    error SafeApproveFailed(address token, address spender, uint256 amount);

    function safeTransfer(IERC20 token, address to, uint256 amount) internal {
        _callOptionalReturn(
            address(token),
            abi.encodeCall(IERC20.transfer, (to, amount)),
            SafeTransferFailed.selector,
            address(0),
            to,
            amount
        );
    }

    function safeTransferFrom(IERC20 token, address from, address to, uint256 amount) internal {
        _callOptionalReturn(
            address(token),
            abi.encodeCall(IERC20.transferFrom, (from, to, amount)),
            SafeTransferFailed.selector,
            from,
            to,
            amount
        );
    }

    function safeApprove(IERC20 token, address spender, uint256 amount) internal {
        _callOptionalReturn(
            address(token),
            abi.encodeCall(IERC20.approve, (spender, amount)),
            SafeApproveFailed.selector,
            address(0),
            spender,
            amount
        );
    }

    function _callOptionalReturn(
        address token,
        bytes memory data,
        bytes4 failureSelector,
        address from,
        address to,
        uint256 amount
    ) private {
        if (token.code.length == 0) {
            if (failureSelector == SafeApproveFailed.selector) {
                revert SafeApproveFailed(token, to, amount);
            }
            revert SafeTransferFailed(token, from, to, amount);
        }

        (bool success, bytes memory returndata) = token.call(data);
        if (!success || (returndata.length != 0 && !abi.decode(returndata, (bool)))) {
            if (failureSelector == SafeApproveFailed.selector) {
                revert SafeApproveFailed(token, to, amount);
            }
            revert SafeTransferFailed(token, from, to, amount);
        }
    }
}
