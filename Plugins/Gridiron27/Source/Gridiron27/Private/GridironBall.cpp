#include "GridironBall.h"

#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "GameFramework/Pawn.h"
#include "GridironPlaceholder.h"

namespace
{
	Gridiron::FVec ToCore(const FVector& V) { return {V.X, V.Y, V.Z}; }
	FVector ToUnreal(const Gridiron::FVec& V) { return FVector(V.X, V.Y, V.Z); }
}

AGridironBall::AGridironBall()
{
	PrimaryActorTick.bCanEverTick = true;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	// 11" long, 6.7" across, pointing along X.
	Mesh = GridironPlaceholder::AddPiece(this, TEXT("Mesh"), RootComponent, GridironPlaceholder::EShape::Sphere,
		FVector::ZeroVector, FVector(28, 2 * Gridiron::FBallSim::Radius, 2 * Gridiron::FBallSim::Radius));
}

void AGridironBall::OnConstruction(const FTransform& Transform)
{
	Super::OnConstruction(Transform);
	GridironPlaceholder::Tint(Mesh, FLinearColor(0.20f, 0.06f, 0.02f));
}

void AGridironBall::PickUp(APawn* NewCarrier)
{
	if (!NewCarrier)
	{
		return;
	}
	Carrier = NewCarrier;
	Sim.Hold();

	const FName HandName(TEXT("hand_r"));
	USceneComponent* Parent = NewCarrier->GetRootComponent();
	FName Socket = NAME_None;
	FVector Offset(15, 32, 15); // tucked at the side of a pawn without a hand
	TInlineComponentArray<USkeletalMeshComponent*> Skeletons(NewCarrier);
	for (USkeletalMeshComponent* Skeleton : Skeletons)
	{
		if (Skeleton->DoesSocketExist(HandName))
		{
			Parent = Skeleton;
			Socket = HandName;
			Offset = HandOffset;
			break;
		}
	}
	AttachToComponent(Parent, FAttachmentTransformRules(EAttachmentRule::SnapToTarget, EAttachmentRule::SnapToTarget, EAttachmentRule::KeepWorld, false), Socket);
	SetActorRelativeLocation(Offset);
}

bool AGridironBall::IsHeldBy(const APawn* Pawn) const
{
	return Pawn && Carrier.Get() == Pawn;
}

void AGridironBall::Throw()
{
	const APawn* Thrower = Carrier.Get();
	if (!Thrower || Sim.State != Gridiron::EBallState::Held)
	{
		return;
	}
	const FVector Facing = Thrower->GetActorForwardVector().GetSafeNormal2D();
	FVector Momentum = Thrower->GetVelocity();
	Momentum.Z = 0;
	// A fixed release point keeps throws consistent whatever pose the arm is in.
	const FVector Release = Thrower->GetActorLocation() + Facing * 40 + FVector(0, 0, 85);

	DetachFromActor(FDetachmentTransformRules::KeepWorldTransform);
	Carrier.Reset();
	Sim.Launch(ToCore(Release), Gridiron::ThrowVelocity(Facing.X, Facing.Y, ThrowSpeed, ThrowLoft, ToCore(Momentum)), ++ThrowCount);
	SetActorLocation(Release);
}

void AGridironBall::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	if (Sim.State == Gridiron::EBallState::Held || Sim.State == Gridiron::EBallState::AtRest)
	{
		return;
	}
	Sim.Advance(DeltaSeconds);

	const FVector Velocity = ToUnreal(Sim.Velocity);
	FRotator Rotation = GetActorRotation();
	if (Sim.State == Gridiron::EBallState::InAir)
	{
		// Tight spiral, nose along the flight path.
		SpinDegrees = FMath::Fmod(SpinDegrees + 3000.0 * DeltaSeconds, 360.0);
		Rotation = Velocity.Rotation();
		Rotation.Roll = SpinDegrees;
	}
	else if (Sim.State == Gridiron::EBallState::Loose)
	{
		// End over end, slowing with the ball.
		Rotation = (FQuat(FVector::CrossProduct(FVector::UpVector, Velocity).GetSafeNormal(),
			Velocity.Size2D() / 14.0 * DeltaSeconds) * GetActorQuat()).Rotator();
	}
	else
	{
		Rotation = FRotator(0, Rotation.Yaw, 0); // lie flat
	}
	SetActorLocationAndRotation(ToUnreal(Sim.Position), Rotation);
}
