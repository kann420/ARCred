// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IRiskReportVerifier {
    struct RiskReport {
        address signer;
        address agent;
        address borrower;
        bytes32 jobId;
        address token;
        uint256 receivableAmount;
        uint256 principal;
        uint256 fee;
        uint256 maxLtvBps;
        uint64 duration;
        uint64 expiresAt;
        bytes32 nonce;
    }

    function verify(RiskReport calldata report, bytes calldata signature)
        external
        view
        returns (address signer, bytes32 digest);

    function verifyAndConsume(RiskReport calldata report, bytes calldata signature)
        external
        returns (address signer, bytes32 digest);

    function usedNonces(address signer, bytes32 nonce) external view returns (bool);
    function usedDigests(bytes32 digest) external view returns (bool);
}
