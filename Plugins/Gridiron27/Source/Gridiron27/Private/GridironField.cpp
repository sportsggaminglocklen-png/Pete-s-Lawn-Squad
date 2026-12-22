#include "GridironField.h"

#include "Components/BoxComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Core/FieldLayout.h"
#include "GridironPlaceholder.h"
#include "ProceduralMeshComponent.h"

AGridironField::AGridironField()
{
	using namespace GridironPlaceholder;
	PrimaryActorTick.bCanEverTick = false;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));

	Ground = AddPiece(this, TEXT("Ground"), RootComponent, EShape::Cube, FVector(0, 0, -50),
		FVector(2 * Gridiron::ApronX, 2 * Gridiron::ApronY, 100));
	Ground->SetCollisionProfileName(TEXT("BlockAll"));

	Paint = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("Paint"));
	Paint->SetupAttachment(RootComponent);
	Paint->SetCollisionProfileName(TEXT("NoCollision"));
	Paint->SetCastShadow(false);

	for (int32 End : {-1, 1})
	{
		constexpr double Thick = 12, PoleSetback = 200;
		const double X = End * Gridiron::EndLineX;
		const double BarZ = Gridiron::CrossbarHeight;
		const double Height = Gridiron::UprightTop - BarZ;
		const TCHAR* Side = End < 0 ? TEXT("Near") : TEXT("Far");
		auto Post = [&](const TCHAR* Part, const FVector& Location, const FVector& Size)
		{
			UStaticMeshComponent* Piece = AddPiece(this, *FString::Printf(TEXT("%s%s"), Side, Part), RootComponent, EShape::Cube, Location, Size);
			Piece->SetCollisionProfileName(TEXT("BlockAll"));
			GoalPosts.Add(Piece);
		};
		Post(TEXT("Pole"), FVector(X + End * PoleSetback, 0, BarZ / 2), FVector(Thick * 2, Thick * 2, BarZ));
		Post(TEXT("Arm"), FVector(X + End * PoleSetback / 2, 0, BarZ), FVector(PoleSetback, Thick, Thick));
		Post(TEXT("Crossbar"), FVector(X, 0, BarZ), FVector(Thick, 2 * Gridiron::GoalPostHalfWidth, Thick));
		Post(TEXT("UprightLeft"), FVector(X, -Gridiron::GoalPostHalfWidth, BarZ + Height / 2), FVector(Thick, Thick, Height));
		Post(TEXT("UprightRight"), FVector(X, Gridiron::GoalPostHalfWidth, BarZ + Height / 2), FVector(Thick, Thick, Height));
	}

	auto Wall = [this](const TCHAR* Name, const FVector& Location, const FVector& HalfSize)
	{
		UBoxComponent* Box = CreateDefaultSubobject<UBoxComponent>(Name);
		Box->SetupAttachment(RootComponent);
		Box->SetRelativeLocation(Location);
		Box->SetBoxExtent(HalfSize);
		Box->SetCollisionProfileName(TEXT("BlockAll"));
		Walls.Add(Box);
	};
	constexpr double HalfHeight = 500, HalfThick = 50;
	const double WallX = Gridiron::ApronX + HalfThick, WallY = Gridiron::ApronY + HalfThick;
	Wall(TEXT("WallNear"), FVector(-WallX, 0, HalfHeight), FVector(HalfThick, WallY, HalfHeight));
	Wall(TEXT("WallFar"), FVector(WallX, 0, HalfHeight), FVector(HalfThick, WallY, HalfHeight));
	Wall(TEXT("WallLeft"), FVector(0, -WallY, HalfHeight), FVector(WallX, HalfThick, HalfHeight));
	Wall(TEXT("WallRight"), FVector(0, WallY, HalfHeight), FVector(WallX, HalfThick, HalfHeight));
}

void AGridironField::OnConstruction(const FTransform& Transform)
{
	Super::OnConstruction(Transform);

	constexpr int32 PaintCount = static_cast<int32>(Gridiron::EPaint::Count);
	// Same order as Gridiron::EPaint.
	const FLinearColor Colors[PaintCount] = {
		FLinearColor(0.02f, 0.06f, 0.02f), FLinearColor(0.03f, 0.15f, 0.03f), FLinearColor(0.04f, 0.20f, 0.045f),
		FLinearColor(0.01f, 0.03f, 0.16f), FLinearColor(0.30f, 0.05f, 0.01f), FLinearColor(0.85f, 0.85f, 0.85f)};

	// One mesh section, and so one draw call, per colour.
	struct FSection
	{
		TArray<FVector> Vertices;
		TArray<int32> Triangles;
		TArray<FVector> Normals;
		TArray<FVector2D> UVs;
	};
	FSection Sections[PaintCount];
	for (const Gridiron::FPaintRect& Rect : Gridiron::BuildFieldLayout())
	{
		// The offsets stop the layers flickering against the ground and each other.
		const double Z = Rect.Paint == Gridiron::EPaint::White ? 2.0 : 1.0;
		FSection& Section = Sections[static_cast<int32>(Rect.Paint)];
		const int32 First = Section.Vertices.Num();
		for (const FVector& Corner : {FVector(Rect.X0, Rect.Y0, Z), FVector(Rect.X0, Rect.Y1, Z), FVector(Rect.X1, Rect.Y1, Z), FVector(Rect.X1, Rect.Y0, Z)})
		{
			Section.Vertices.Add(Corner);
			Section.Normals.Add(FVector::UpVector);
			Section.UVs.Add(FVector2D(Corner.X, Corner.Y) / Gridiron::Yard);
		}
		Section.Triangles.Append({First, First + 1, First + 2, First, First + 2, First + 3});
	}

	Paint->ClearAllMeshSections();
	const TArray<FColor> NoColors;
	const TArray<FProcMeshTangent> NoTangents;
	for (int32 Index = 0; Index < PaintCount; ++Index)
	{
		const FSection& Section = Sections[Index];
		Paint->CreateMeshSection(Index, Section.Vertices, Section.Triangles, Section.Normals, Section.UVs, NoColors, NoTangents, false);
		GridironPlaceholder::Tint(Paint, Colors[Index], Index);
	}

	GridironPlaceholder::Tint(Ground, Colors[static_cast<int32>(Gridiron::EPaint::Apron)]);
	for (UStaticMeshComponent* Post : GoalPosts)
	{
		GridironPlaceholder::Tint(Post, FLinearColor(0.9f, 0.6f, 0.02f));
	}
}
