// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IJobSettlementEscrow {
    function releaseToVault(bytes32 jobId, address vault) external returns (uint256 amount);
}
