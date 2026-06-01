// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "./interfaces/IERC20.sol";
import {IJobReceivableManager} from "./interfaces/IJobReceivableManager.sol";
import {SafeTransferLib} from "./libraries/SafeTransferLib.sol";
import {ReentrancyGuard} from "./utils/ReentrancyGuard.sol";

contract MockERC8183JobEscrow is ReentrancyGuard {
    using SafeTransferLib for IERC20;

    enum MockJobStatus {
        None,
        Funded,
        Approved,
        Settled,
        Cancelled
    }

    struct MockJob {
        address payer;
        address agent;
        address token;
        uint256 amount;
        uint256 approvedAmount;
        MockJobStatus status;
    }

    IJobReceivableManager public immutable receivableManager;
    mapping(bytes32 => MockJob) public jobs;

    event MockJobFunded(
        bytes32 indexed jobId, address indexed payer, address indexed agent, address token, uint256 amount
    );
    event MockJobApproved(bytes32 indexed jobId, uint256 approvedAmount);
    event MockJobSettled(bytes32 indexed jobId, uint256 settlementAmount, uint256 payerRefund);
    event MockJobCancelled(bytes32 indexed jobId, uint256 refundAmount);

    error InvalidMockJob();
    error MockJobAlreadyExists(bytes32 jobId);
    error MockJobNotFound(bytes32 jobId);
    error InvalidMockJobStatus(bytes32 jobId, MockJobStatus status);
    error UnauthorizedMockJobCaller(address caller);

    constructor(IJobReceivableManager receivableManager_) {
        if (address(receivableManager_) == address(0)) {
            revert InvalidMockJob();
        }
        receivableManager = receivableManager_;
    }

    function createAndFundJob(bytes32 jobId, address agent, IERC20 token, uint256 amount) external nonReentrant {
        if (jobId == bytes32(0) || agent == address(0) || address(token) == address(0) || amount == 0) {
            revert InvalidMockJob();
        }
        if (jobs[jobId].status != MockJobStatus.None) {
            revert MockJobAlreadyExists(jobId);
        }

        jobs[jobId] = MockJob({
            payer: msg.sender,
            agent: agent,
            token: address(token),
            amount: amount,
            approvedAmount: 0,
            status: MockJobStatus.Funded
        });

        token.safeTransferFrom(msg.sender, address(this), amount);
        receivableManager.registerEscrowedReceivable(jobId, msg.sender, agent, address(token), amount, address(this));

        emit MockJobFunded(jobId, msg.sender, agent, address(token), amount);
    }

    function approveJob(bytes32 jobId) external {
        MockJob storage job = _loadJob(jobId);
        _approveJob(jobId, job, job.amount);
    }

    function approveJob(bytes32 jobId, uint256 approvedAmount) external {
        MockJob storage job = _loadJob(jobId);
        _approveJob(jobId, job, approvedAmount);
    }

    function settleJob(bytes32 jobId) external nonReentrant {
        MockJob storage job = _loadJob(jobId);
        if (msg.sender != job.payer) {
            revert UnauthorizedMockJobCaller(msg.sender);
        }
        if (job.status != MockJobStatus.Approved) {
            revert InvalidMockJobStatus(jobId, job.status);
        }

        uint256 settlementAmount = job.approvedAmount;
        uint256 payerRefund = job.amount - settlementAmount;
        job.status = MockJobStatus.Settled;

        IERC20(job.token).safeTransfer(address(receivableManager), settlementAmount);
        receivableManager.settleEscrowedReceivable(jobId, settlementAmount);

        if (payerRefund != 0) {
            IERC20(job.token).safeTransfer(job.payer, payerRefund);
        }

        emit MockJobSettled(jobId, settlementAmount, payerRefund);
    }

    function cancelJob(bytes32 jobId) external nonReentrant {
        MockJob storage job = _loadJob(jobId);
        if (msg.sender != job.payer) {
            revert UnauthorizedMockJobCaller(msg.sender);
        }
        if (job.status != MockJobStatus.Funded) {
            revert InvalidMockJobStatus(jobId, job.status);
        }

        uint256 refundAmount = job.amount;
        job.status = MockJobStatus.Cancelled;

        receivableManager.cancelEscrowedReceivable(jobId);
        IERC20(job.token).safeTransfer(job.payer, refundAmount);

        emit MockJobCancelled(jobId, refundAmount);
    }

    function _approveJob(bytes32 jobId, MockJob storage job, uint256 approvedAmount) private {
        if (msg.sender != job.payer) {
            revert UnauthorizedMockJobCaller(msg.sender);
        }
        if (job.status != MockJobStatus.Funded) {
            revert InvalidMockJobStatus(jobId, job.status);
        }
        if (approvedAmount == 0 || approvedAmount > job.amount) {
            revert InvalidMockJob();
        }

        job.approvedAmount = approvedAmount;
        job.status = MockJobStatus.Approved;

        receivableManager.approveEscrowedReceivable(jobId, approvedAmount);
        emit MockJobApproved(jobId, approvedAmount);
    }

    function _loadJob(bytes32 jobId) private view returns (MockJob storage job) {
        job = jobs[jobId];
        if (job.status == MockJobStatus.None) {
            revert MockJobNotFound(jobId);
        }
    }
}
