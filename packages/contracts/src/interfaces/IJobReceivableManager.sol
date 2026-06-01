// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IJobReceivableManager {
    enum ReceivableStatus {
        Unregistered,
        Escrowed,
        Approved,
        Financed,
        Settled,
        Defaulted,
        Cancelled
    }

    struct Receivable {
        bytes32 jobId;
        address payer;
        address agent;
        address token;
        address escrow;
        address vault;
        uint256 escrowedAmount;
        uint256 approvedAmount;
        uint256 principal;
        uint256 fee;
        uint64 registeredAt;
        uint64 financedAt;
        uint64 dueAt;
        ReceivableStatus status;
    }

    function getReceivable(bytes32 jobId) external view returns (Receivable memory);

    function registerEscrowedReceivable(
        bytes32 jobId,
        address payer,
        address agent,
        address token,
        uint256 escrowedAmount,
        address escrow
    ) external;

    function approveEscrowedReceivable(bytes32 jobId, uint256 approvedAmount) external;
    function cancelEscrowedReceivable(bytes32 jobId) external;

    function registerApprovedReceivable(
        bytes32 jobId,
        address payer,
        address agent,
        address token,
        uint256 approvedAmount
    ) external;

    function markFinanced(bytes32 jobId, address vault, address borrower, uint256 principal, uint256 fee, uint64 dueAt)
        external;

    function settleEscrowedReceivable(bytes32 jobId, uint256 settlementAmount) external;
    function settleApprovedReceivable(bytes32 jobId) external;
    function markDefaulted(bytes32 jobId) external;
}
