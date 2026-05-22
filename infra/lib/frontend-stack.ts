import * as cdk from 'aws-cdk-lib/core';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import { Construct } from 'constructs';

export class FrontendStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // Retrieve the deploymentId from CDK context for resource namespacing
    const deploymentId: string = this.node.tryGetContext('deploymentId') ?? 'default';

    // --- S3 Bucket (private, auto-delete on destroy) ---
    const siteBucket = new s3.Bucket(this, 'SiteBucket', {
      bucketName: `frontend-${deploymentId}-${this.account}-${this.region}`,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // --- CloudFront Function for SPA routing (append /index.html) ---
    const spaRoutingFunction = new cloudfront.Function(this, 'SpaRoutingFunction', {
      functionName: `spa-routing-${deploymentId}`,
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(`
function handler(event) {
  var request = event.request;
  var uri = request.uri;

  // If URI has no file extension and doesn't end with /
  // treat it as an SPA route and serve index.html
  if (!uri.includes('.')) {
    if (uri.endsWith('/')) {
      request.uri = uri + 'index.html';
    } else {
      request.uri = uri + '/index.html';
    }
  }

  return request;
}
      `),
    });

    // --- Origin Access Control (OAC) ---
    const oac = new cloudfront.S3OriginAccessControl(this, 'SiteOAC', {
      description: `OAC for FrontendStack ${deploymentId}`,
      signing: cloudfront.Signing.SIGV4_NO_OVERRIDE,
    });

    // --- CloudFront Distribution ---
    const distribution = new cloudfront.Distribution(this, 'SiteDistribution', {
      comment: `Frontend distribution for deployment ${deploymentId}`,
      defaultRootObject: 'index.html',
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket, {
          originAccessControl: oac,
        }),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        functionAssociations: [
          {
            function: spaRoutingFunction,
            eventType: cloudfront.FunctionEventType.VIEWER_REQUEST,
          },
        ],
      },
      errorResponses: [
        {
          httpStatus: 403,
          responseHttpStatus: 200,
          responsePagePath: '/index.html',
        },
        {
          httpStatus: 404,
          responseHttpStatus: 200,
          responsePagePath: '/index.html',
        },
      ],
    });

    // --- CloudFormation Outputs ---
    new cdk.CfnOutput(this, 'BucketName', {
      description: 'S3 bucket name for frontend assets',
      value: siteBucket.bucketName,
      exportName: `${deploymentId}-BucketName`,
    });

    new cdk.CfnOutput(this, 'DistributionId', {
      description: 'CloudFront distribution ID',
      value: distribution.distributionId,
      exportName: `${deploymentId}-DistributionId`,
    });

    new cdk.CfnOutput(this, 'DistributionDomainName', {
      description: 'CloudFront distribution domain name',
      value: distribution.distributionDomainName,
      exportName: `${deploymentId}-DistributionDomainName`,
    });
  }
}
