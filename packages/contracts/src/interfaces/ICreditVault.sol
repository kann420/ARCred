// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface ICreditVault {
    enum LoanStatus {
        None,
        Active,
        Repaid,
        Defaulted
    }

    struct Loan {
        bytes32 jobId;
        address borrower;
        address agent;
        address riskSigner;
        uint256 principal;
        uint256 fee;
        uint256 repaidAmount;
        uint64 financedAt;
        uint64 dueAt;
        bytes32 riskDigest;
        LoanStatus status;
    }

    function recordRepayment(bytes32 jobId, uint256 amount) external;
    function getLoan(bytes32 jobId) external view returns (Loan memory);
}
